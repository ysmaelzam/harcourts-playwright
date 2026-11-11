FROM mcr.microsoft.com/playwright:v1.65.0-noble
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends xvfb x11vnc novnc websockify \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/browser
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY scripts/browser-server.mjs scripts/browser-health.cjs ./scripts/
USER pwuser
CMD ["node", "/opt/browser/scripts/browser-server.mjs"]
