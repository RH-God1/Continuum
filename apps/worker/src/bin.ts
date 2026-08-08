/**
 * The worker's process entry. Kept as its own file so importing the module
 * that CONTAINS main() never starts a resident loop — a test that imports
 * the start path must be able to drive it without becoming a daemon.
 */
import { main } from './main.js';

main();
