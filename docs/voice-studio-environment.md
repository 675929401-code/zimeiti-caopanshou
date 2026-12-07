# 智音工坊服务配置

这些变量由服务器的共享环境文件提供，不能把凭据写入仓库。

- `ARK_API_KEY`：Seed Audio 1.5 的方舟服务凭据。
- `VOLCENGINE_TTS3_API_KEY`：可选的 TTS 3.0 专用凭据；未设置时使用语音服务现有凭据。此变量本身不会启用 TTS 3.0。
- `VOICE_ADMIN_CANARY_MODELS`：逗号分隔的管理员验收模型 ID。
- `VOICE_VERIFIED_MODELS`：逗号分隔的已验证模型 ID。启用前先核对模型目录、价格与对应接口配置。

Seed Audio 1.5 的媒体模型 ID：

- `seed-audio-1.5-video-voiceover`
- `seed-audio-1.5-video-translation`
- `seed-audio-1.5-audio-separation`

`seed-tts-3.0` 独立启用。本批发布不启用该模型。

本批实际服务器配置和备份摘要记录在发布批次的 `voice-environment-receipt.json`。环境开关不代表上游账号有余额；模板预览和“做同款”引用无需重新生成媒体，发起新合成时仍按所用上游服务计费。
