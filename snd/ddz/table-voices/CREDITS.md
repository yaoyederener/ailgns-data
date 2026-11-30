# 欢乐不洗牌斗地主 · 四川普通话（川普）报牌配音

这套配音是在本地使用 Qwen3-TTS CustomVoice 的川渝声线与川普指令整句合成的游戏音频：
- **玩家（player）**：`Eric`（原生蜀地成都男声）
- **左家（male）**：`Uncle_Fu`（幽默成都茶馆大叔川普风格）
- **右家（female）**：`Vivian`（清脆俏皮成都妹子川普风格）

包含全部 63 句牌桌报牌与互动语音（单张、对子、三张、顺子、连对、飞机、炸弹「雄起」、王炸「安逸惨咯」、叫地主「搞起」、不出「要不起过咯」、加倍、超级加倍、明牌、春天「巴适得板」、反春天及剩一两张警报）。每句均经过去静音、85Hz 高通清噪与广播级响度均衡后导出为 24 kHz 单声道 WAV。

模型：[Qwen3-TTS-12Hz-1.7B-CustomVoice](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice/tree/0c0e3051f131929182e2c023b9537f8b1c68adfe)（Apache-2.0），本地运行使用 [MLX-Audio](https://github.com/Blaizzy/mlx-audio) 和 [4 位量化权重](https://huggingface.co/mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-4bit/tree/f35faf19b0cc2160865af64ecf0f22f83d335135)。
