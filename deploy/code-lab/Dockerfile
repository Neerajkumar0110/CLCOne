# Learner Code Lab (2026-12-14): the same VS Code (OpenVSCode Server) the staff
# use, but in its own container — non-root user, only the learner folders
# mounted, no access to the CRM source, its .env, or the server's localhost
# services. Served by nginx at /code-lab/ behind the CRM ticket check.
FROM gitpod/openvscode-server:latest
USER root
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      python3 python3-pip python3-venv python3-dev build-essential \
      openjdk-17-jdk-headless nodejs npm sqlite3 curl unzip less nano \
 && rm -rf /var/lib/apt/lists/* \
 && ln -sf /usr/bin/python3 /usr/local/bin/python \
 && python3 -m venv /opt/py \
 && /opt/py/bin/pip install --no-cache-dir numpy pandas matplotlib scikit-learn seaborn requests flask fastapi uvicorn pytest ipykernel \
 && chown -R openvscode-server:openvscode-server /opt/py
ENV PATH=/opt/py/bin:$PATH
USER openvscode-server
ENV OPENVSCODE_SERVER_ROOT=/home/.openvscode-server
RUN for e in ms-python.python ms-toolsai.jupyter redhat.java vscjava.vscode-java-debug esbenp.prettier-vscode usernamehw.errorlens ritwickdey.LiveServer; do \
      ${OPENVSCODE_SERVER_ROOT}/bin/openvscode-server --install-extension "$e" || true; done
RUN mkdir -p /home/workspace/.openvscode-server/data/Machine \
 && printf '{\n "workbench.startupEditor": "none",\n "files.autoSave": "afterDelay",\n "files.autoSaveDelay": 1000,\n "python.defaultInterpreterPath": "/opt/py/bin/python",\n "telemetry.telemetryLevel": "off",\n "security.workspace.trust.enabled": false\n}\n' > /home/workspace/.openvscode-server/data/Machine/settings.json
