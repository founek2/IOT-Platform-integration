
#!/usr/bin/env bash
set -e

# The client SDK comes from the IOT-Platform submodule (vendor/iot-platform)
git submodule update --init --recursive

name="docker-registry-write.iotdomu.cz/iot-platform/integration"
hash=$(git rev-parse --short HEAD)
docker buildx inspect default > /dev/null || docker buildx create --use
docker buildx build --platform linux/amd64,linux/arm64 \
    -t "$name:$hash" -t "$name:latest" --push --progress plain .