FROM node:22-alpine
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
WORKDIR /opt/qa
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund \
    && ln -s /opt/qa/node_modules /node_modules
COPY playwright.config.ts ./
COPY bin ./bin
COPY scripts/login.mjs ./scripts/login.mjs
COPY smoke ./smoke
COPY examples ./examples
USER node
ENTRYPOINT ["node", "/opt/qa/bin/qa.mjs"]
CMD ["smoke"]
