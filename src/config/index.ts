/**
 * CIC Config Module
 * Loads, validates, and exports configuration
 */

import { loadConfig } from './ConfigLoader.ts';
import { validateConfig } from './ConfigValidator.ts';

const config = loadConfig();
validateConfig(config);

export type { CICConfig, CloudRoutingRuleConfig } from './ConfigLoader.ts';
export { loadConfig, resolvePackageRoot } from './ConfigLoader.ts';
export { validateConfig } from './ConfigValidator.ts';
export { cloudGateway, DEFAULT_CLOUD_ROUTING_RULES, printCloudRoutingConfig } from './cloudRoutingConfig.ts';
export default config;


