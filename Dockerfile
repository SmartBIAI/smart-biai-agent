FROM node:22-bookworm-slim AS whisper-build
WORKDIR /build
RUN apt-get update && apt-get install -y --no-install-recommends cmake g++ make && rm -rf /var/lib/apt/lists/*
ADD https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/refs/tags/v1.8.3 /build/whisper.tar.gz
RUN echo '870ba21409cdf66697dc4db15ebdb13bc67037d76c7cc63756c81471d8f1731a  /build/whisper.tar.gz' | sha256sum -c - \
    && mkdir whisper && tar -xzf whisper.tar.gz --strip-components=1 -C whisper \
    && cmake -S whisper -B out -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF \
      -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF -DGGML_NATIVE=OFF \
      -DGGML_SSE42=OFF -DGGML_AVX=OFF -DGGML_AVX2=OFF -DGGML_FMA=OFF -DGGML_F16C=OFF -DGGML_BMI2=OFF \
    && cmake --build out --target whisper-cli --parallel 4

FROM whisper-build AS whisper-accelerated
ARG TARGETARCH
RUN if [ "${TARGETARCH:-$(dpkg --print-architecture)}" = amd64 ]; then \
      cmake -S whisper -B out-avx2 -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF \
        -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF -DGGML_NATIVE=OFF \
        -DGGML_SSE42=ON -DGGML_AVX=ON -DGGML_AVX2=ON -DGGML_FMA=ON -DGGML_F16C=ON -DGGML_BMI2=OFF \
        && cmake --build out-avx2 --target whisper-cli --parallel 4; \
    else mkdir -p out-avx2/bin && cp out/bin/whisper-cli out-avx2/bin/whisper-cli; fi

FROM node:22-bookworm-slim AS asr-model
ADD https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin /ggml-small-q5_1.bin
RUN echo 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb  /ggml-small-q5_1.bin' | sha256sum -c - \
    && chmod 644 /ggml-small-q5_1.bin

FROM node:22-bookworm-slim
ENV NODE_ENV=production BIAI_HOST=0.0.0.0 PORT=4173 BIAI_DATA_DIR=/data
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-noto-cjk espeak-ng && rm -rf /var/lib/apt/lists/*
ENV BIAI_RECORDING_WHISPER=/usr/local/bin/whisper-cli \
    BIAI_RECORDING_WHISPER_MODEL=/usr/local/share/whisper/ggml-small-q5_1.bin
RUN install -d -m 0755 /usr/local/share/whisper /usr/local/share/doc/whisper.cpp /usr/local/share/doc/openai-whisper
COPY --from=whisper-build /build/out/bin/whisper-cli /usr/local/bin/whisper-cli
COPY --from=whisper-build /build/whisper/LICENSE /usr/local/share/doc/whisper.cpp/LICENSE
COPY --from=asr-model /ggml-small-q5_1.bin /usr/local/share/whisper/ggml-small-q5_1.bin
ADD https://raw.githubusercontent.com/openai/whisper/v20240930/LICENSE /usr/local/share/doc/openai-whisper/LICENSE
RUN echo 'b5d65a59060e68c4ff940e1eddfa6f94b2d68fdf58ed7f4dd57721c997e35e9d  /usr/local/share/doc/openai-whisper/LICENSE' | sha256sum -c - \
    && chmod 644 /usr/local/share/doc/openai-whisper/LICENSE
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY server.mjs integrations.mjs live-jobs.mjs mock.mjs media-storage.mjs web-access.mjs ./
COPY image-jobs.mjs generation-models.js ./
COPY agent.mjs agent-mock.mjs ./
COPY web-sessions.mjs ./
COPY account-tags.mjs social-data.mjs account-works.mjs ./
COPY upload-assets.mjs ./
COPY automation.mjs automation-draft.mjs ./
COPY content-operations.mjs campaign-production.mjs campaign-usage.mjs ./
COPY project-intake.mjs project-sources.mjs project-pdf.mjs ./
COPY recording-jobs.mjs recording-media.mjs recording-analysis.mjs recording-pacing.mjs recording-exports.mjs doubao-tts.mjs voice-catalog.mjs ./
COPY web/index.html web/app.js web/styles.css web/workbench.css ./web/
COPY web/account-properties.js web/account-tag-controls.js ./web/
COPY web/automation.js ./web/
COPY web/publication-copy.js ./web/
COPY web/content-operations.js ./web/
COPY web/recording.js ./web/
COPY web/login.html web/login.js web/login.css ./web/
COPY web/tutorial.html web/tutorial.js web/tutorial.css ./web/
COPY web/material-video-guide.html web/project-promotion-guide.html ./web/
COPY web/brand/ ./web/brand/
COPY web/demo-assets/sample-video.mp4 web/demo-assets/sample-cover.jpg ./web/demo-assets/
COPY LICENSE ./
RUN install -d -m 0755 /usr/local/libexec \
    && mv /usr/local/bin/whisper-cli /usr/local/libexec/whisper-cli-generic
COPY --from=whisper-accelerated /build/out-avx2/bin/whisper-cli /usr/local/libexec/whisper-cli-avx2
RUN printf '%s\n' \
    '#!/bin/sh' \
    'flags=$(grep -m 1 '"'"'^flags[[:space:]]*:'"'"' /proc/cpuinfo 2>/dev/null || true)' \
    'for feature in sse4_2 avx avx2 fma f16c; do' \
    '    case " $flags " in' \
    '        *" $feature "*) ;;' \
    '        *) exec /usr/local/libexec/whisper-cli-generic "$@" ;;' \
    '    esac' \
    'done' \
    'exec /usr/local/libexec/whisper-cli-avx2 "$@"' \
    > /usr/local/bin/whisper-cli \
    && chmod 0755 /usr/local/bin/whisper-cli
RUN mkdir -p /data && chown node:node /data
USER node
RUN echo 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb  /usr/local/share/whisper/ggml-small-q5_1.bin' | sha256sum -c - \
    && test -r /usr/local/share/doc/openai-whisper/LICENSE \
    && whisper-cli --help >/dev/null 2>&1
EXPOSE 4173
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4173/healthz',{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.mjs"]
