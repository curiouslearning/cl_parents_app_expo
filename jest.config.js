/** Jest config for the crEvents data-pipeline unit tests.
 * Runs in a node environment; React Native / Firebase / Expo native modules are
 * stubbed via moduleNameMapper so the pure logic can be exercised in isolation.
 */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/lib'],
  moduleNameMapper: {
    '\\.(png|jpg|jpeg|gif|webp)$': '<rootDir>/test/mocks/assetStub.js',
    '^@react-native-async-storage/async-storage$':
      '<rootDir>/test/mocks/asyncStorage.ts',
    '^react-native$': '<rootDir>/test/mocks/reactNative.ts',
    '^@react-native-firebase/firestore$':
      '<rootDir>/test/mocks/firebaseFirestore.ts',
    '^@react-native-firebase/app$': '<rootDir>/test/mocks/firebaseApp.ts',
    '^@react-native-firebase/auth$': '<rootDir>/test/mocks/firebaseAuth.ts',
    '^expo-constants$': '<rootDir>/test/mocks/expoConstants.ts',
    '^expo-application$': '<rootDir>/test/mocks/expoApplication.ts',
    '^@/(.*)$': '<rootDir>/$1',
  },
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        isolatedModules: true,
        tsconfig: 'tsconfig.jest.json',
      },
    ],
  },
};
