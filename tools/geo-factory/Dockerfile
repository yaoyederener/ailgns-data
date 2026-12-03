FROM python:3.12-slim

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    TZ=Asia/Shanghai

RUN apt-get update && apt-get install -y --no-install-recommends \
      git openssh-client ca-certificates curl tzdata \
    && pip install --no-cache-dir esprima \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /workspace
CMD ["python3", "tools/geo-factory/factory.py", "--daemon"]
