const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["dist/*"],
  },
  {
    // eslint-config-expo 56+ turns on the React Compiler rules of
    // eslint-plugin-react-hooks as errors. The code they flag ran unchanged on
    // SDK 54 (the compiler skips a component that breaks a rule), so they are
    // warnings until each site is reworked in its own change (issue #44).
    rules: {
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/static-components': 'warn',
    },
  },
]);
