# GPU image for the separation worker + API. Run on a cloud GPU (RunPod, Modal, Lambda, etc).
FROM pytorch/pytorch:2.7.0-cuda12.6-cudnn9-runtime

RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libsndfile1 && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
# Bake the model into the image so the first job doesn't download it.
RUN python -c "from demucs.pretrained import get_model; get_model('htdemucs')"
COPY app ./app

ENV STEMBEAT_DATA_DIR=/data STEMBEAT_DEVICE=cuda
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
