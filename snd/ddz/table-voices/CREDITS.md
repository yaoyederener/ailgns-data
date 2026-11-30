# 茶馆斗地主 · 报牌配音

这套配音是在本地使用 Qwen3-TTS CustomVoice 的预设声线整句合成的游戏音频。玩家使用 Dylan，左家使用 Uncle_Fu，右家使用 Vivian。

每一句独立生成。对子按牌桌习惯念作“一对十”等；炸弹和王炸使用单独的表演提示。成品裁掉多余静音、平衡响度，再导出为 24 kHz 单声道 WAV。

模型：[Qwen3-TTS-12Hz-1.7B-CustomVoice](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice/tree/0c0e3051f131929182e2c023b9537f8b1c68adfe)（Apache-2.0）。本地运行使用 [MLX-Audio](https://github.com/Blaizzy/mlx-audio) 和 [4 位量化权重](https://huggingface.co/mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-4bit/tree/f35faf19b0cc2160865af64ecf0f22f83d335135)。
