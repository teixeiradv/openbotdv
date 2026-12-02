### Added

- Agents can make images, videos and audio again with the user's own fal.ai API key: `list_media_models`,
  `generate_image`, `generate_video` and `generate_audio` (text to speech and music). The fal.ai
  account of the key pays, not OpenBot credits. The file shows in the chat and is saved in the
  `media` folder of the agent's workspace.
- Settings > Media (own key) adds, tests and removes the fal.ai key, and has the switch "Ask before
  making media" (on by default), which shows an approval card in the chat before each file.
