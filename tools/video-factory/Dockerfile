FROM python:3.12-slim

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    VF_WORK_DIR=/data/work \
    VF_OUT_DIR=/data/out \
    VF_STATE_DIR=/data/state

# ffmpeg + libass + Noto 全语种字体（英文 / 韩文 CJK / 印度语 Devanagari 零乱码）
RUN apt-get update && apt-get install -y --no-install-recommends \
      ffmpeg \
      fontconfig \
      fonts-noto-core \
      fonts-noto-cjk \
      fonts-noto-extra \
      ca-certificates \
      curl \
    && fc-cache -fv \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt /app/
RUN pip install -r /app/requirements.txt

COPY . /app/

RUN mkdir -p /data/work /data/out /data/state

# 默认启动 24/7 全自动会议巡检 + 三语切片与完整版生产守护进程
CMD ["python3", "meeting_factory.py", "--daemon"]
