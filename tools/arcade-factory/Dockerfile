FROM mcr.microsoft.com/playwright/python:v1.49.1-noble

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    TZ=Asia/Shanghai

RUN apt-get update && apt-get install -y --no-install-recommends \
      git openssh-client nodejs ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /workspace
CMD ["python3", "tools/arcade-factory/factory.py", "--daemon"]
