ARG DEBIAN=trixie

FROM rust:1-slim-${DEBIAN} AS yardd
ARG YARD_BUILD_ID=docker
ENV YARD_BUILD_ID=${YARD_BUILD_ID}
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY apps/daemon apps/daemon
COPY apps/desktop/src-tauri apps/desktop/src-tauri
COPY scripts/remote-install.sh scripts/remote-install.sh
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target \
    cargo build --release --locked -p yardd \
    && cp target/release/yardd /usr/local/bin/yardd

FROM oven/bun:1.4.4-debian AS manifests
WORKDIR /src
COPY . .
RUN mkdir /manifests \
    && cp package.json bun.lock bunfig.toml /manifests/ \
    && find apps packages tools -mindepth 2 -maxdepth 2 -name package.json -exec cp --parents {} /manifests \;

FROM oven/bun:1.4.4-debian AS web
WORKDIR /src
COPY --from=manifests /manifests ./
RUN bun install --frozen-lockfile --filter @crew/web --filter @crew/claude-sidecar
COPY apps/web apps/web
RUN cd apps/web && bunx vite build
COPY packages packages
RUN cd packages/claude-sidecar && bun build --compile src/main.ts --outfile /out/yard-claude

FROM node:24-${DEBIAN}-slim
ARG CODEX_VERSION=0.180.0
ARG CLAUDE_VERSION=2.1.325
ARG PLAYWRIGHT_MCP_VERSION=0.0.88

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
       bash ca-certificates curl git gnupg openssh-client procps tini \
       chromium fonts-liberation fonts-noto-color-emoji adwaita-icon-theme \
       tigervnc-standalone-server openbox tint2 pcmanfm xterm xdotool scrot \
    && install -d -m 0755 /etc/apt/keyrings \
    && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg \
       -o /etc/apt/keyrings/githubcli-archive-keyring.gpg \
    && chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg \
    && echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
       > /etc/apt/sources.list.d/github-cli.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends gh \
    && apt-get purge -y gnupg && apt-get autoremove -y \
    && rm -rf /var/lib/apt/lists/* \
    && git config --system credential.https://github.com.helper '!/usr/bin/gh auth git-credential'

RUN install -d /etc/chromium/policies/managed \
    && echo '{"PasswordManagerEnabled":false,"AutofillCreditCardEnabled":false,"BrowserSignin":0,"CommandLineFlagSecurityWarningsEnabled":false}' \
       > /etc/chromium/policies/managed/crew.json

RUN npm install -g "@openai/codex@${CODEX_VERSION}" "@anthropic-ai/claude-code@${CLAUDE_VERSION}" "@playwright/mcp@${PLAYWRIGHT_MCP_VERSION}" \
    && npm cache clean --force

RUN case "$(dpkg --print-architecture)" in \
       amd64) arch=x86_64 sum=73a40ba6c7a1c4d2dc92f59976dfb043203e52d714d20efc906297a254a7a838 ;; \
       arm64) arch=aarch64 sum=0e36be83aaffe3e7d035547b5c7bd496c27c9b1d0956353ed47fcae39f9f3f08 ;; \
       *) exit 1 ;; \
    esac \
    && curl -fsSL "https://github.com/rtk-ai/rtk/releases/download/v1.4.0/rtk-oss-${arch}-unknown-linux-musl.tar.gz" -o /tmp/rtk.tar.gz \
    && echo "$sum  /tmp/rtk.tar.gz" | sha256sum -c - \
    && tar -xzf /tmp/rtk.tar.gz -C /usr/local/bin rtk \
    && rm /tmp/rtk.tar.gz

RUN usermod -l yard -d /home/yard -m node \
    && groupmod -n yard node \
    && install -d -o yard -g yard /workspace

COPY --from=yardd /usr/local/bin/yardd /usr/local/bin/yardd
COPY --from=web /src/apps/web/dist /opt/crew/ui/dist
COPY --from=web /out/yard-claude /opt/crew/yard-claude
COPY --chmod=755 scripts/docker-start.sh /opt/crew/docker-start.sh

ENV YARD_BIND=0.0.0.0 \
    YARD_KEEPER=off \
    YARD_WORKSPACE=/workspace \
    YARD_CODEX_SANDBOX=danger-full-access \
    YARD_BROWSER_ARGS="--no-sandbox --disable-dev-shm-usage" \
    YARD_PORT=47717 \
    YARD_ROOT=/opt/crew \
    YARD_SIDECAR=/opt/crew/yard-claude \
    SHELL=/bin/bash \
    HOME=/home/yard \
    LANG=C.UTF-8 \
    DISABLE_AUTOUPDATER=1 \
    RTK_TELEMETRY_DISABLED=1

USER yard
WORKDIR /workspace
VOLUME ["/home/yard", "/workspace"]
EXPOSE 47717

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD curl -fsS "http://127.0.0.1:${YARD_PORT}/health" || exit 1

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["/opt/crew/docker-start.sh"]
