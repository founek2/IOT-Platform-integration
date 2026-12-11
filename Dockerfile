FROM denoland/deno:2.5.3

ENV PATH="${PATH}:/root/.local/bin"

# Ping is required for tizen
RUN apt update && apt install -y pipx inetutils-ping && apt clean && pipx install catt

WORKDIR /app

COPY deno.json deno.lock ./
RUN deno install --allow-import
COPY ./ ./

# Modules are imported on demand at runtime, so cache all of them up front
RUN deno cache src/index.ts src/bridges/*.ts src/devices/*.ts src/bots/*.ts src/custom/*.ts

# --unstable-fs is required for localStorage package
CMD ["deno", "run", "-A", "--unstable-net", "--unstable-fs", "--unsafely-ignore-certificate-errors", "src/index.ts", "--config", "/config.yaml"]