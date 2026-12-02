### Changed

- Settings > Media (own key) has a new layout: the key field can show or hide the key, "Save and
  test" checks the key at once, the result shows as a success or error message, a saved key can be
  tested, replaced or removed, the confirmation switch says what it does, and the models are listed
  by kind with their defaults.
- What's new, the mobile billing note and the Grok video error no longer mention OpenBot credits.

### Fixed

- The fal.ai key test no longer calls a valid key that cannot read the account balance invalid. It
  first checks the key on the fal.ai queue, then reads the balance when the key can.
