// Loaded before every test file (see the "test" script) so env validation sees NODE_ENV=test.
process.env.NODE_ENV = 'test';

// Never use MONGODB_URI in tests, so they can't touch a dev or shared database
process.env.MONGODB_URI = process.env.MONGODB_TEST_URI || 'mongodb://127.0.0.1:27017';
