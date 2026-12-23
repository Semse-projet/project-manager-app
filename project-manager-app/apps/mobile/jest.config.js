module.exports = {
  preset: "jest-expo",
  testPathIgnorePatterns: ["/node_modules/", "/.expo/"],
  setupFiles: ["./jest.setup.js"],
  // jest-expo cold renders can exceed the 5s default on loaded/slow machines
  // (TravelScreen/TimerScreen suites flake under load, pass in isolation).
  // A hung test still fails at 15s; this only gives slow-but-correct renders room.
  testTimeout: 15000,
  moduleNameMapper: {
    "^@semse/design-tokens$": "<rootDir>/../../packages/design-tokens/dist/index.js",
    "^@semse/schemas$": "<rootDir>/../../packages/schemas/dist/index.js",
    "^@semse/shared/prometeo-html$": "<rootDir>/../../packages/shared/dist/prometeo-html.js",
    "^@semse/shared/prometeo-suggestions$": "<rootDir>/../../packages/shared/dist/prometeo-suggestions.js",
    "^@semse/shared/prometeo-dictation$": "<rootDir>/../../packages/shared/dist/prometeo-dictation.js",
    "^@semse/shared/prometeo-project-picker$": "<rootDir>/../../packages/shared/dist/prometeo-project-picker.js",
    "^@semse/shared/prometeo-session-recap$": "<rootDir>/../../packages/shared/dist/prometeo-session-recap.js",
    "^@semse/shared/prometeo-pdf$": "<rootDir>/../../packages/shared/dist/prometeo-pdf.js",
    "^@semse/shared/prometeo-preferences$": "<rootDir>/../../packages/shared/dist/prometeo-preferences.js",
    "^@semse/shared/prometeo-grounding$": "<rootDir>/../../packages/shared/dist/prometeo-grounding.js",
    "^@semse/shared/prometeo-alerts$": "<rootDir>/../../packages/shared/dist/prometeo-alerts.js",
    "^@semse/shared/prometeo-message$": "<rootDir>/../../packages/shared/dist/prometeo-message.js",
    "^@semse/shared/prometeo-chat-history$": "<rootDir>/../../packages/shared/dist/prometeo-chat-history.js",
    "^@semse/shared/prometeo-thread-edit$": "<rootDir>/../../packages/shared/dist/prometeo-thread-edit.js",
    "^@semse/shared/prometeo-attachments$": "<rootDir>/../../packages/shared/dist/prometeo-attachments.js",
    "^@semse/shared/prometeo-job-cards$": "<rootDir>/../../packages/shared/dist/prometeo-job-cards.js",
  },
};
