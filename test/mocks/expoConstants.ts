// Stub for expo-constants. Default to StoreClient (Expo Go) so isReportingAvailable
// is false in tests unless a test overrides Constants.executionEnvironment.
export enum ExecutionEnvironment {
  Bare = 'bare',
  Standalone = 'standalone',
  StoreClient = 'storeClient',
}

const Constants = {
  executionEnvironment: ExecutionEnvironment.StoreClient,
};

export default Constants;
