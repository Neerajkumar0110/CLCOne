// Curriculum v2 additions — "Intern_X_AI_Program_Curriculum_with_Orientation_and_GitHub.pdf"
// (received 2026-12-09). Everything that is NEW against v1 (scripts/data/internxCurriculum.js):
//   • Unit 00  — Pre-Course Basic Preparation & Orientation (Week 0, kind 'orientation')
//   • Unit 01A — Advanced GitHub & Deployment (kind 'unit')
//   • a 5-session Revision Week after every unit (kind 'revision')
// Units 01–13 themselves are unchanged and stay as they are in the database.
// `order` = CourseModule.order (v1 units use 10, 20, … 130).
// Used by scripts/addCurriculumV2.cjs only.

const ch = (sessionLabel, title, points, hours = 1.5) => ({ sessionLabel, title, hours, points });
const rev = (n, sessions) => sessions.map(([title, points], i) => ch(`R${n}.${i + 1}`, title, points));

const FOUNDATION_V2 = [
  {
    order: 5,
    kind: 'orientation',
    title: 'Unit 00 — Pre-Course Basic Preparation & Orientation',
    weeks: '00',
    overview:
      'One common week for every Foundation and Elite learner before formal teaching: the programme vocabulary, tools, workflows and major subject areas in plain English. Orientation only — it does not replace the main curriculum. A Computer Basic Test is taken as a separate entry gate before this week.',
    chapters: [
      ch('P1 · Day 1', 'Programme Orientation, Computer-to-Code Workflow & Python', [
        'Programme structure: Foundation Plan (46 weeks) and Elite Plan (76 weeks); what a technical coding programme involves',
        'Python use cases; Python vs ordinary applications; installing and running Python (conceptual)',
        'VS Code as code editor; terminal/command prompt; pip as package installer; virtual environment as an isolated project workspace',
        'Files, folders and file extensions; first-script demonstration',
        'Activity: run a simple script in VS Code; identify editor, terminal, file and output; locate a file, create a folder, open a .py file',
        "Outcome: learner can describe Python's role and identify the basic development environment",
      ]),
      ch('P2 · Day 2', 'Data, Files, SQL, Jupyter & Working with the Web', [
        'Variables and data types as containers; strings, lists and dictionaries; JSON as structured data; file I/O; error handling as graceful recovery',
        'Databases, tables, rows and columns; SQL and SQLite; Python-to-SQL connection; Pandas, CSV',
        'Jupyter Notebook/Lab: Markdown vs code cells; APIs, HTTP GET/POST, responses and status codes; web scraping and ethical boundaries',
        'Activity: CSV/JSON → Pandas preview → SQLite table → SELECT query; run a pre-written notebook cell; a safe sample API request',
        'Outcome: learner can explain when a file, JSON, spreadsheet, database, SQL query, notebook or API is useful',
      ]),
      ch('P3 · Day 3', 'AI Foundations: NLP, LLMs, Prompting, APIs & RAG', [
        'AI vs automation vs Machine Learning vs LLM; NLP and why text needs preprocessing',
        'Tokenisation, stop words, stemming/lemmatisation, POS tagging, NER; keyword extraction, TF-IDF, semantic similarity, embeddings',
        'LLMs and the transformer concept; tokens, context window, temperature, top-p; prompt structure, zero-shot/few-shot prompting',
        'LLM APIs and authentication; JSON output; function/tool calling; LangChain/LlamaIndex overview; RAG, vector databases and semantic search',
        'Activity: text cleaning and keyword extraction on one paragraph; vague vs well-structured prompt; document question-answer flow',
        'Outcome: learner can distinguish NLP, LLM, prompt, API, embedding, vector search and RAG',
      ]),
      ch('P4 · Day 4', 'Machine Learning, Probability & AI Agent Architecture', [
        "Rules vs ML vs LLM; supervised and unsupervised learning; probability, conditional probability, Bayes' theorem intuition, distributions, confidence scores",
        'Training vs test data, train/test split, cross-validation; classification vs regression; Decision Tree, Logistic Regression, Random Forest, KNN (recognition level)',
        'Features and labels; accuracy, precision, recall, confusion matrix; overfitting; feature importance and SHAP',
        'AI agent vs chatbot vs automation; perception/reasoning/action/memory loop; ReAct, plan-and-execute; tools; memory; LangGraph; multi-agent patterns',
        'Activity: spam or keyword-difficulty example; draw an agent flow; classify situations as rules, ML, LLM or agent use cases',
        'Outcome: learner can explain what an ML model predicts and how an agent differs from a chatbot',
      ]),
      ch('P5 · Day 5', 'Domain Use Cases, Production Lifecycle & Elite Extensions', [
        'SEO overview: search intent, keywords, volume, difficulty, SERP, competitor research, content gaps, reporting; links to real business systems',
        'Agent production lifecycle: testing, logging, monitoring, guardrails, APIs, FastAPI, Docker, secrets, cloud deployment, dashboards',
        'Foundation capstone overview: one autonomous AI management system from the 15 domains',
        'Elite additions: advanced ML, LoRA/QLoRA, RL, system design, microservices, caching, security, AWS/GCP, Kubernetes, CI/CD, MLOps, research, SaaS, compliance, enterprise capstone',
        'Activity: end-to-end architecture walkthrough; Foundation vs Elite journey comparison; test briefing',
        'Outcome: learner can describe the programme journey, Foundation vs Elite topics and the purpose of a capstone',
      ]),
    ],
    assessment: {
      title: 'Pre-Course Assessment — Basic Preparation Test',
      brief: [
        'Taken after Day 5. Tests conceptual familiarity with what was introduced during the week, not coding ability.',
        '30 multiple-choice questions (single best answer) · 1 mark each, 30 marks, no negative marking · 30–40 min',
        'Readiness benchmark: 70% (21/30), a proposed threshold pending programme-leadership approval. Learners below it get a short doubt-clearing / re-orientation session and a retest.',
      ],
    },
  },
  {
    order: 15,
    kind: 'revision',
    title: 'Revision Week — Unit 01 (Python & SQL)',
    weeks: '07',
    overview: 'No new topics. Each daily 1.5-hour class revisits Unit 01 through a short recap, guided practice and doubt-clearing.',
    chapters: rev(1, [
      ['Revision — Python Core Recap', ['Variables, data types, operators, strings, lists, tuples, sets, dictionaries and JSON (S1–S6)', 'Quick-fire practice exercises; fixing common beginner errors']],
      ['Revision — Control Flow, Functions & Modules', ['if/elif/else, loops, functions and scope, modules, file I/O and error handling (S7–S11)', 'Debug-the-script exercises in pairs']],
      ['Revision — OOP, APIs & Web Scraping', ['Classes, inheritance and polymorphism; rebuilding the Agent class skeleton (S12–S14)', 'requests + BeautifulSoup recap; ethical scraping rules (S15–S16)']],
      ['Revision — Pandas & SQL', ['DataFrames: filtering, groupby, merge (S17)', 'SQL drills on the keyword database: SELECT, GROUP BY, JOINs; sqlite3 + pandas (S18–S22)']],
      ['Revision — Regex, Async, Jupyter & Unit Wrap-Up', ['Regular expressions, async basics and Jupyter data exploration (S23–S28)', 'Unit 1 Assessment debrief: common mistakes and model solutions', 'Open doubt-clearing; readiness check for Unit 2']],
    ]),
  },
  {
    order: 16,
    kind: 'unit',
    title: 'Unit 01A — Advanced GitHub & Deployment',
    weeks: '08',
    overview:
      'Git keeps a complete history of your project; GitHub stores it online and is where teams review work; deployment puts the application on the internet with a live link. Take a Python/Jupyter project already built and publish it the way professional developers do. 11 sessions (2 a day on Days 1–4, 3 on Day 5). Tools: Git, GitHub, GitHub Actions; Vercel for frontend and Render for backend where needed.',
    chapters: [
      ch('G1 · Day 1', 'Git Fundamentals & Professional Version Control', ['Git vs GitHub; distributed version control; repository, working tree and staging area', 'git init, status, add, commit, log, diff; meaningful commit messages', 'restore, reset and revert: differences and safe recovery', 'Lab: initialise a Python/Jupyter project, commit changes, inspect diffs and recover from a simple mistake']),
      ch('G2 · Day 1', 'GitHub Fundamentals & Remote Repository Management', ['Repositories and project structure; clone, remote, push, pull and fetch', 'README structure; Issues, releases, visibility and repository settings', 'GitHub CLI overview; collaboration etiquette', 'Lab: create a GitHub repository, connect the local project, push changes and publish a useful README']),
      ch('G3 · Day 2', 'Advanced Branching & Collaboration', ['Feature branches; branch naming and strategy', 'Merge vs rebase concepts; identifying and resolving merge conflicts', 'Pull Requests, reviews, fork vs clone and protected branches', 'Lab: create a feature branch, open a PR, review changes, resolve a conflict and merge safely']),
      ch('G4 · Day 2', 'Project Version Control Lab', ['.gitignore: exclude caches, checkpoints, local files and secrets', 'requirements.txt and dependency tracking; professional README', 'Project structure, tags and release basics; Jupyter/Python project cleanup', 'Lab: convert an existing Python/Jupyter project into a clean, portfolio-ready repository']),
      ch('G5 · Day 3', 'Deployment Fundamentals & Application Preparation', ['Localhost vs production; frontend, backend and API deployment concepts', 'Build/runtime dependencies, Python version, start commands and ports', 'Environment variables, secrets and platform selection', 'Lab: inspect a sample app and prepare dependencies, build/start commands and environment configuration']),
      ch('G6 · Day 3', 'Live Deployment Lab: GitHub to Cloud', ['Connect a GitHub repository to a hosting platform', 'Configure build/start settings and environment variables/secrets', 'Vercel frontend and Render backend where the architecture needs them; verify the live URL and logs', 'Lab: deploy an application from GitHub, validate its live URL and fix one common deployment issue']),
      ch('G7 · Day 4', 'Advanced Git Workflows & Release Management', ['Git Flow vs trunk-based development; stash and safe recovery', 'revert vs reset; cherry-pick concept', 'Tags, semantic versioning, release checklist and rollback strategy', 'Lab: simulate a release, tag a version, introduce a faulty change and recover safely']),
      ch('G8 · Day 4', 'CI/CD with GitHub Actions', ['CI/CD concepts; workflow YAML structure', 'Triggers, jobs, steps and runners', 'Automated install/test/lint checks; secrets and workflow logs', 'Lab: create a GitHub Actions workflow that runs checks on push or Pull Request']),
      ch('G9 · Day 5', 'Production Deployment & Environment Management', ['Development, staging and production environments', 'Environment variables, secret handling and rotation basics', 'Domains, HTTPS/SSL, CORS, API configuration and database connectivity; production-readiness checklist', 'Lab: review a deployed project against a production-readiness and security checklist']),
      ch('G10 · Day 5', 'Deployment Troubleshooting & Observability Lab', ['Build and dependency failures; version incompatibility', 'Port, runtime and start-command errors; status codes', 'Application/deployment logs, health checks, rollback and redeploy', 'Lab: diagnose deliberately introduced failures, fix configuration and redeploy']),
      ch('G11 · Day 5', 'Capstone: GitHub-to-Live Application', ['Select and refine an existing deployable Python/Jupyter project', 'Clean Git history, repository, feature branch and Pull Request', 'Dependencies, environment variables, secrets and basic CI checks', 'Lab: local/Jupyter → Git → GitHub → branch/PR → CI → cloud deployment → live validation']),
    ],
    assessment: {
      title: 'Unit 1A Capstone — GitHub-to-Live Application',
      brief: [
        'Deliverables: (1) GitHub repository with clean, meaningful commit history; (2) README.md with overview, prerequisites, installation, usage and deployment notes; (3) .gitignore and dependency file; (4) .env.example with placeholder names only; (5) at least one feature branch and Pull Request; (6) a basic GitHub Actions workflow with run evidence; (7) a working live URL, or instructor-approved deployment evidence; (8) deployment checklist, troubleshooting note and a short live demo or recorded walkthrough.',
        'Vercel + Render is a suggested option, not mandatory; single-platform deployment where the project has no separate frontend and backend.',
      ],
    },
  },
  {
    order: 17,
    kind: 'revision',
    title: 'Revision Week — Unit 01A (GitHub & Deployment)',
    weeks: '09',
    overview: 'No new topics. Each daily 1.5-hour class revisits Unit 01A before the unit assessment.',
    chapters: [
      ch('R1A.1', 'Revision — Git & GitHub Recap', ['Staging, commits, diffs and safe recovery with restore, reset and revert (G1)', 'Remotes: clone, push, pull, fetch; README and repository settings (G2)']),
      ch('R1A.2', 'Revision — Branching, Pull Requests & Repository Readiness', ['Feature branches, PRs, reviews and a merge-conflict drill (G3)', '.gitignore, requirements.txt and portfolio-ready repository check (G4)']),
      ch('R1A.3', 'Revision — Deployment & Environments', ['Build/start commands, ports, environment variables and secrets (G5–G6)', 'Staging vs production, CORS, HTTPS and the production-readiness checklist (G9)']),
      ch('R1A.4', 'Revision — Release Management & CI', ['Tags, semantic versioning, rollback and recovery practice (G7)', 'Fixing a failing GitHub Actions workflow (G8)']),
      ch('R1A.5', 'Revision — Troubleshooting Drill & Capstone Completion', ['Timed drill: diagnose and fix a broken deployment (G10)', "Capstone completion and review of each learner's repository and live URL (G11)", 'Assessment briefing and open doubt-clearing']),
    ],
    assessment: {
      title: 'Unit 1A Assessment — Advanced GitHub, Version Control & Deployment',
      brief: [
        'Conducted after the Unit 1A revision week, separately from the Python assessment. 30 MCQs · 1 mark each, 30 marks, no negative marking · 35–40 min.',
        'Split: Git fundamentals 5, GitHub & repositories 5, Branching & collaboration 5, Deployment & configuration 6, CI/CD & GitHub Actions 4, Security & troubleshooting 5.',
        'Capstone rubric (30 points): repository quality 5, Git workflow 5, dependencies/configuration/secrets 5, CI workflow 5, deployment/live validation 5, documentation/troubleshooting 5.',
      ],
    },
  },
  {
    order: 25,
    kind: 'revision',
    title: 'Revision Week — Unit 02 (NLP & LLMs)',
    weeks: '13',
    overview: 'No new topics. Each daily 1.5-hour class revisits Unit 02 through a short recap, guided practice and doubt-clearing.',
    chapters: rev(2, [
      ['Revision — Text Preprocessing & spaCy Pipeline', ['Tokenisation, stop words, stemming vs lemmatisation; POS tagging and NER (S29–S30)', 'Hands-on: clean and tag a fresh set of web copy']],
      ['Revision — Keyword Extraction & Embeddings', ['TF-IDF and YAKE keyword extraction (S31)', 'Embeddings and cosine similarity for content gap analysis (S32)']],
      ['Revision — Sentiment, Classification & Search Intent', ['VADER, TextBlob and Hugging Face pipelines; intent classification (S33)', 'Walkthrough of the NLP micro test with model answers (S34)']],
      ['Revision — LLM Fundamentals', ['Transformers (conceptual), tokens, context window, temperature and top-p (S35–S39)', 'Zero-shot, few-shot and chain-of-thought prompting; summarisation; BLEU and ROUGE']],
      ['Revision — NLP Pipeline Rebuild & Unit Wrap-Up', ['Rebuild the scrape → clean → extract → classify → summarise pipeline end to end', 'Unit 2 Assessment debrief: common mistakes and model solutions', 'Open doubt-clearing; readiness check for Unit 3']],
    ]),
  },
  {
    order: 35,
    kind: 'revision',
    title: 'Revision Week — Unit 03 (LLM APIs & Prompting)',
    weeks: '18',
    overview: 'No new topics. Each daily 1.5-hour class revisits Unit 03 through a short recap, guided practice and doubt-clearing.',
    chapters: rev(3, [
      ['Revision — LLM APIs Recap', ['OpenAI and Anthropic APIs: authentication, models, parameters, streaming and pricing (S40–S41)', 'Practice: the same task on two providers; compare cost and output']],
      ['Revision — Prompt Engineering', ['Instruction clarity, roles, output constraints, chain-of-thought, JSON prompting and templates (S42–S44)', 'Walkthrough of the prompt engineering micro test (S45)']],
      ['Revision — Structured Output & LangChain', ['JSON mode, function calling / tool use and Pydantic validation (S46–S47)', 'LangChain chains, output parsers and memory (S48–S49)']],
      ['Revision — RAG & Vector Databases', ['Document loading, chunking, embedding and LlamaIndex query engines (S50–S51)', 'FAISS, Pinecone, ChromaDB; hybrid search; token and cost optimisation (S52–S57)']],
      ['Revision — Mini RAG Rebuild & Unit Wrap-Up', ['Rebuild a small RAG system from scratch without notes', 'Unit 3 Assessment debrief: common mistakes and model solutions', 'Open doubt-clearing; readiness check for Unit 4']],
    ]),
  },
  {
    order: 45,
    kind: 'revision',
    title: 'Revision Week — Unit 04 (ML & Probability)',
    weeks: '23',
    overview: 'No new topics. Each daily 1.5-hour class revisits Unit 04 through a short recap, guided practice and doubt-clearing.',
    chapters: rev(4, [
      ['Revision — Probability Recap', ["Events, independence, conditional probability and Bayes' theorem (S59–S62)", 'Distributions and confidence scores; setting thresholds for agent decisions (S63–S64)']],
      ['Revision — The ML Workflow', ['ML vs rules vs LLMs; training a first model in a notebook (S58, S65)', 'Confusion matrix, accuracy, precision, recall, overfitting, train/test split and cross-validation (S66–S67)']],
      ['Revision — Algorithms & Feature Engineering', ['Logistic Regression, Random Forest and KNN compared on one dataset (S68)', 'Choosing features, encoding, missing values and scaling (S69)']],
      ['Revision — SEO Models, Explainability & Clustering', ['Keyword difficulty predictor and MAE (S70)', 'Feature importance, SHAP values and K-Means keyword clustering (S71–S72)']],
      ['Revision — Models as Agent Tools & Unit Wrap-Up', ['ML vs LLM vs rules decision framework; saving and loading models with joblib (S73–S74)', 'Unit 4 Assessment debrief: common mistakes and model solutions', 'Open doubt-clearing; readiness check for Unit 5']],
    ]),
  },
  {
    order: 55,
    kind: 'revision',
    title: 'Revision Week — Unit 05 (AI Agent Architecture)',
    weeks: '29',
    overview: 'No new topics. Each daily 1.5-hour class revisits Unit 05 through a short recap, guided practice and doubt-clearing.',
    chapters: rev(5, [
      ['Revision — Agent Fundamentals & Planning', ['Perception → Reasoning → Action → Memory loop; PEAS model; agent types (S76–S77)', 'ReAct, Plan-and-Execute and Tree-of-Thoughts patterns (S78–S79)']],
      ['Revision — Tool Use & Function Calling', ['Designing tools and Pydantic tool schemas; tool chaining and error recovery (S80–S82)', 'Walkthrough of the Tool Builder micro test (S83)']],
      ['Revision — Agent Memory Systems', ['Short-term, long-term, vector and entity memory (S84–S86)', 'Episodic memory with Redis/SQLite; memory compression']],
      ['Revision — LangGraph & Multi-Agent Systems', ['State graphs, nodes, edges, cycles and checkpointing (S87–S89)', 'Sequential, parallel and supervisor/worker patterns; CrewAI (S90–S92)']],
      ['Revision — Observability, Debugging & Unit Wrap-Up', ['LangSmith tracing; handling hallucinations and tool failures (S93–S99)', 'Unit 5 Assessment debrief: common mistakes and model solutions', 'Open doubt-clearing; readiness check for Unit 6']],
    ]),
  },
  {
    order: 65,
    kind: 'revision',
    title: 'Revision Week — Unit 06 (SEO & Agent Features)',
    weeks: '38',
    overview: 'No new topics. Each daily 1.5-hour class revisits Unit 06 through a short recap, guided practice and doubt-clearing.',
    chapters: rev(6, [
      ['Revision — SEO Fundamentals & APIs', ['Crawling, indexing, ranking signals and search intent (S100–S101)', 'SerpAPI, DataForSEO, Search Console; rate limiting and caching (S102–S103)']],
      ['Revision — Keyword Research & Content Generation', ['Seed expansion, intent clustering and long-tail discovery (S104–S106)', 'AI content briefs, article drafting and content scoring (S107–S109)']],
      ['Revision — Technical SEO & Rank Tracking', ['Sitemaps, robots.txt, broken links and schema markup (S110–S111)', 'Scheduled SERP monitoring and alerts; content audit micro test walkthrough (S112–S114)']],
      ['Revision — Publishing, Integrations & Reporting', ['WordPress, Webflow and Notion publishing pipeline (S115–S119)', 'Slack, email, PDF reports and Streamlit basics (S120–S123)']],
      ['Revision — Full Agent Integration & Unit Wrap-Up', ['End-to-end walkthrough of the integrated SEO agent; Celery and configuration (S124–S135)', 'Unit 6 Assessment debrief: common mistakes and model solutions', 'Open doubt-clearing; readiness check for Unit 7']],
    ]),
  },
  {
    order: 75,
    kind: 'revision',
    title: 'Revision Week — Unit 07 (Productionisation & Capstone)',
    weeks: '46',
    overview: 'No new topics. Each daily 1.5-hour class revisits Unit 07 before the final demonstration.',
    chapters: rev(7, [
      ['Revision — Docker & Containerisation', ['Dockerfile, docker-compose and .env management (S136–S139)', 'Multi-container setup: agent + Redis + ChromaDB + ML model server']],
      ['Revision — FastAPI & Cloud Deployment', ['REST and WebSocket endpoints, API keys, background tasks (S140–S143)', 'Deployment, secrets management and CI with GitHub Actions (S144–S147)']],
      ['Revision — Guardrails & Streamlit Dashboard', ['Input validation, rate limiting, cost circuit-breakers, human-in-the-loop (S148–S149)', 'Management dashboard, live logs and one-click triggers (S150–S153)']],
      ['Revision — Capstone Review', ["Architecture walkthrough of each student's capstone; code review findings", 'Fixing open issues; documentation and README check']],
      ['Revision — Programme Revision & Demo Rehearsal', ['Units 1–7 concept map: how every unit fits into the final system', 'Rehearsal of the 15-minute live demonstration with panel-style Q&A', 'Open doubt-clearing']],
    ]),
  },
];

const ELITE_V2_EXTRA = [
  {
    order: 85,
    kind: 'revision',
    title: 'Revision Week — Unit 08 (ML Engineering)',
    weeks: '51',
    overview: 'No new topics. Each daily 1.5-hour class revisits Unit 08.',
    chapters: rev(8, [
      ['Revision — Supervised Learning & Pipelines', ['Linear and logistic regression, decision trees, sklearn pipelines (S157–S160)', 'Cross-validation and GridSearchCV practice']],
      ['Revision — Feature Engineering & SHAP', ['SERP feature extraction and encoding categorical features (S161–S163)', 'Feature selection and explaining model decisions with SHAP']],
      ['Revision — LLM Fine-Tuning', ['PEFT, LoRA/QLoRA and preparing an instruction dataset (S164–S166)', 'Training workflow and GGUF quantisation']],
      ['Revision — Model Deployment', ['Walkthrough of the ML pipeline micro test (S167–S168)', 'Serving and versioning models with FastAPI + HuggingFace (S169–S171)']],
      ['Revision — Reinforcement Learning & Unit Wrap-Up', ['MDPs, reward shaping, bandits and Q-learning recap (S172–S180)', 'Unit 8 Assessment debrief: common mistakes and model solutions', 'Open doubt-clearing; readiness check for Unit 9']],
    ]),
  },
  {
    order: 95,
    kind: 'revision',
    title: 'Revision Week — Unit 09 (System Design)',
    weeks: '57',
    overview: 'No new topics. Each daily 1.5-hour class revisits Unit 09.',
    chapters: rev(9, [
      ['Revision — Scalable System Design Principles', ['CAP theorem, consistency, scaling and load balancing (S181–S184)', 'Choosing between SQL, NoSQL and vector databases']],
      ['Revision — Queues & Microservices', ['Message queues, async dispatch, dead-letter queues and retries (S185–S188)', 'Service decomposition, REST vs gRPC, API Gateway (S189–S192)']],
      ['Revision — Caching, Rate Limiting & Cost Control', ['Redis and semantic caching for LLM responses (S195–S198)', 'Token budgets and cost dashboards']],
      ['Revision — Security for AI Agent Systems', ['Prompt injection defences and secrets management (S199–S202)', 'PII detection and OAuth2 for integrations']],
      ['Revision — Design Practice & Unit Wrap-Up', ['Timed system design interview practice; case study recap (S193–S194, S203–S210)', 'Unit 9 Assessment debrief: common mistakes and model solutions', 'Open doubt-clearing; readiness check for Unit 10']],
    ]),
  },
  {
    order: 105,
    kind: 'revision',
    title: 'Revision Week — Unit 10 (Cloud, MLOps & DevOps)',
    weeks: '64',
    overview: 'No new topics. Each daily 1.5-hour class revisits Unit 10.',
    chapters: rev(10, [
      ['Revision — Cloud Core Services', ['EC2, S3, RDS, Lambda, ECS; VPC, Security Groups, IAM (S211–S214)', 'Managed AI services: Bedrock and Vertex AI']],
      ['Revision — Kubernetes', ['Pods, Services, Deployments, ConfigMaps, autoscaling and Helm (S215–S218)', 'Practice: redeploy a service and scale it']],
      ['Revision — CI/CD & Observability', ['GitHub Actions pipeline: test → build → push → deploy (S219–S221)', 'Prometheus, Grafana, Loki and tracing; cloud deploy micro test walkthrough (S222–S226)']],
      ['Revision — MLOps & Terraform', ['Experiment tracking, model registry, DVC and drift detection (S227–S230)', 'Terraform providers, resources, state and modules (S231–S234)']],
      ['Revision — Production Readiness & Unit Wrap-Up', ['Health checks, graceful shutdown, runbooks and cost review (S235–S240)', 'Unit 10 Assessment debrief: common mistakes and model solutions', 'Open doubt-clearing; readiness check for Unit 11']],
    ]),
  },
  {
    order: 115,
    kind: 'revision',
    title: 'Revision Week — Unit 11 (AI Research Skills)',
    weeks: '69',
    overview: 'No new topics. Each daily 1.5-hour class revisits Unit 11.',
    chapters: rev(11, [
      ['Revision — Reading Research Papers', ['Paper structure, skimming vs deep reading, where to find papers (S241–S244)', 'Practice: critical read of one short paper']],
      ['Revision — Key Agent Papers', ['ReAct, Toolformer, AutoGPT and AgentBench recap (S245–S248)', 'What each paper changed in practice']],
      ['Revision — Agent Frameworks Compared', ['AutoGen, CrewAI, MetaGPT, Swarm / Assistants API (S249–S252)', 'Adopt vs build-custom decision exercise']],
      ['Revision — Benchmarking & Evaluation', ['GAIA, WebArena and SWE-bench (S253–S255)', 'Custom evaluation suites and statistical significance']],
      ['Revision — Implementation, Writing & Unit Wrap-Up', ['Lessons from the paper implementation lab; technical writing and ADRs (S256–S264)', 'Unit 11 Assessment debrief: common mistakes and model solutions', 'Open doubt-clearing; readiness check for Unit 12']],
    ]),
  },
  {
    order: 125,
    kind: 'revision',
    title: 'Revision Week — Unit 12 (Product & Business)',
    weeks: '73',
    overview: 'No new topics. Each daily 1.5-hour class revisits Unit 12.',
    chapters: rev(12, [
      ['Revision — Product Thinking', ['User research, jobs-to-be-done and MVP scoping (S265–S268)', 'Product-market fit signals']],
      ['Revision — Monetisation & SaaS Architecture', ['Subscription vs usage-based pricing (S269–S272)', 'Multi-tenant architecture and Stripe integration']],
      ['Revision — Ethics, Compliance & Legal', ['AI Act basics and copyright in AI-generated content (S273–S276)', 'GDPR and responsible deployment']],
      ['Revision — MVP & Pitch Deck Review', ['Peer review of each micro-SaaS MVP and landing page (S277–S288)', 'Tightening the 10-slide pitch deck']],
      ['Revision — Mock Pitch & Unit Wrap-Up', ['Second mock investor pitch with panel-style feedback', 'Unit 12 Assessment debrief: common mistakes and strong examples', 'Open doubt-clearing; readiness check for the Advanced Capstone']],
    ]),
  },
  {
    order: 135,
    kind: 'revision',
    title: 'Revision Week — Unit 13 (Advanced Capstone)',
    weeks: '76',
    overview: 'No new topics. Each daily 1.5-hour class revisits Unit 13 before the final demonstration.',
    chapters: rev(13, [
      ['Revision — Multi-Agent & ML Components Review', ['Supervisor and sub-agent architecture walkthrough', 'Custom ML models, deployment and MLflow versioning']],
      ['Revision — Cloud, CI/CD & Observability Review', ['Kubernetes, Terraform and auto-scaling check', 'Pipeline, tracing, cost dashboards and drift alerts']],
      ['Revision — Platform Completeness Check', ['Multi-tenancy, billing and React dashboard', 'System design doc, API docs, ADRs and runbook']],
      ['Revision — Units 8–12 Consolidated Revision', ['Concept map across ML engineering, system design, MLOps, research and product', 'Open doubt-clearing on any earlier unit']],
      ['Revision — Final Demo Rehearsal', ['Full run-through of the pitch deck and 20-minute live panel demo', 'Panel-style Q&A drill and final feedback']],
    ]),
  },
];

module.exports = { FOUNDATION_V2, ELITE_V2_EXTRA };
