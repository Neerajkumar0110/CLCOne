// Ported near-verbatim from python-test-platform's
// src/services/codeExecutionService.js (ESM -> CommonJS only). Runs candidate
// Python code against Judge0's hosted CE API for the PROGRAMMING question
// type. Requires JUDGE0_API_KEY (see backend/.env) — without it, runCode /
// grading fail gracefully with a clear error instead of crashing.

const JUDGE0_BASE_URL = 'https://judge0-ce.p.rapidapi.com';
const JUDGE0_HOST = 'judge0-ce.p.rapidapi.com';
const PYTHON_LANGUAGE_ID = process.env.JUDGE0_PYTHON_LANGUAGE_ID || 71;
// Judge0 CE has no NumPy / Pandas / scikit-learn (checked 2026-12-04). Code that
// imports them runs in our own free sandbox instead: a Docker container on the
// server (image built from /root/pyrunner/Dockerfile — python 3.11, numpy
// 1.26.4, pandas 2.2.2, scikit-learn 1.5.1). No network, 256 MB, 1 CPU, 64
// processes, read-only, no capabilities, non-root, killed after 10 s.
// PY_SANDBOX_IMAGE=clc-pyrunner:1 turns it on (VPS .env); without it (laptop)
// such code still goes to Judge0 and fails the import, as before.
const SANDBOX_IMAGE = process.env.PY_SANDBOX_IMAGE || '';
const NEEDS_ML = /^\s*(?:import|from)\s+(?:numpy|pandas|sklearn|scipy)\b/m;
const SANDBOX_MAX = 4; // containers at once — the rest wait their turn
const OUTPUT_CAP = 64 * 1024;
let sandboxBusy = 0;
const sandboxQueue = [];
const target = () => ({ base: JUDGE0_BASE_URL, host: JUDGE0_HOST, lang: PYTHON_LANGUAGE_ID });

function runInSandbox(code, stdin = '') {
  const { spawn } = require('child_process');
  const name = `pyrun-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const args = [
    'run', '--rm', '-i', '--name', name,
    '--network', 'none', '--memory', '256m', '--memory-swap', '256m', '--cpus', '1', '--pids-limit', '64',
    '--read-only', '--tmpfs', '/tmp:rw,size=16m,mode=1777', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    SANDBOX_IMAGE, 'timeout', '-s', 'KILL', '10', 'python3', '-I', '-c',
    // the program arrives on fd 3-free stdin: first line = its length, then code, then the learner's stdin
    'import sys;n=int(sys.stdin.readline());src=sys.stdin.read(n);exec(compile(src,"script.py","exec"),{"__name__":"__main__"})',
  ];
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let done = false;
    const p = spawn('docker', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const finish = (r) => {
      if (done) return;
      done = true;
      clearTimeout(hard);
      resolve(r);
    };
    // docker itself stuck (pull, daemon) — remove the container and give up
    const hard = setTimeout(() => {
      spawn('docker', ['rm', '-f', name], { stdio: 'ignore' });
      finish({ success: false, output: out.trim(), error: 'Time limit exceeded.' });
    }, 25000);
    p.stdout.on('data', (d) => { if (out.length < OUTPUT_CAP) out += d.toString('utf8'); });
    p.stderr.on('data', (d) => { if (err.length < OUTPUT_CAP) err += d.toString('utf8'); });
    p.on('error', (e) => finish({ success: false, output: '', error: `Sandbox unavailable: ${e.message}` }));
    p.on('close', (codeNo) => {
      const killed = codeNo === 137;
      finish({ success: codeNo === 0, output: out.slice(0, OUTPUT_CAP).trim(), error: codeNo === 0 ? '' : killed ? 'Time limit exceeded (10 s) or memory limit reached.' : err.trim().split('\n').slice(-12).join('\n') || 'Execution failed.' });
    });
    const body = Buffer.from(String(code || ''), 'utf8');
    p.stdin.on('error', () => {});
    p.stdin.end(Buffer.concat([Buffer.from(`${body.length}\n`), body, Buffer.from(String(stdin || ''), 'utf8')]));
  });
}

// at most SANDBOX_MAX containers at a time
async function sandboxed(code, stdin) {
  if (sandboxBusy >= SANDBOX_MAX) await new Promise((r) => sandboxQueue.push(r));
  sandboxBusy += 1;
  try {
    return await runInSandbox(code, stdin);
  } finally {
    sandboxBusy -= 1;
    const next = sandboxQueue.shift();
    if (next) next();
  }
}

const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 500;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toBase64(str) {
  return Buffer.from(str ?? '', 'utf-8').toString('base64');
}

function fromBase64(str) {
  if (!str) return '';
  return Buffer.from(str, 'base64').toString('utf-8');
}

async function callJudge0(code, stdin) {
  const apiKey = process.env.JUDGE0_API_KEY;
  if (!apiKey) {
    throw new Error('JUDGE0_API_KEY is not set.');
  }

  const t = target();
  const res = await fetch(`${t.base}/submissions?base64_encoded=true&wait=true`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-RapidAPI-Key': apiKey,
      'X-RapidAPI-Host': t.host,
    },
    body: JSON.stringify({
      language_id: t.lang,
      source_code: toBase64(code),
      stdin: toBase64(stdin),
    }),
  });

  if (!res.ok) {
    throw new Error(`Judge0 request failed with status ${res.status}`);
  }

  const data = await res.json();
  const statusId = data.status?.id;

  const success = statusId === 3;

  const stderr = fromBase64(data.stderr);
  const compileOutput = fromBase64(data.compile_output);
  const message = fromBase64(data.message);

  let error = '';
  if (!success) {
    error = stderr || compileOutput || message || data.status?.description || 'Execution failed.';
  }

  return {
    success,
    output: fromBase64(data.stdout).trim(),
    error: error.trim(),
  };
}

async function runPythonCode(code, stdin = '') {
  // NumPy / Pandas / scikit-learn → our own sandbox (free, no Judge0 needed)
  if (SANDBOX_IMAGE && NEEDS_ML.test(code || '')) return sandboxed(code, stdin);
  let lastError = 'Execution service unavailable.';

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await callJudge0(code, stdin);
    } catch (err) {
      lastError = err.message || 'Execution service unavailable.';
      console.error(`Judge0 execution error (attempt ${attempt}/${MAX_ATTEMPTS}):`, lastError);
      if (attempt < MAX_ATTEMPTS) {
        await sleep(RETRY_DELAY_MS * attempt);
      }
    }
  }

  return { success: false, output: '', error: lastError };
}

function normalizeOutput(str) {
  return (str || '').trim().replace(/\r\n/g, '\n');
}

module.exports = { runPythonCode, normalizeOutput };
