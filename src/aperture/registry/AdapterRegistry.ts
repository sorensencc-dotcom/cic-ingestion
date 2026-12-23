/**
 * Phase 27: Aperture — Adapter Registry
 * Central registry for all executable adapters
 */

import { Adapter, AdapterDefinition } from '../types';

/**
 * Simple JSON Schema validator
 * Validates: type, required fields, enum
 */
function validateAgainstSchema(input: any, schema: any): { valid: boolean; errors?: string[] } {
  const errors: string[] = [];

  if (schema.type && typeof input !== schema.type) {
    errors.push(`Expected type ${schema.type}, got ${typeof input}`);
  }

  if (schema.properties && typeof input === 'object' && input !== null) {
    for (const field of schema.required || []) {
      if (!(field in input)) {
        errors.push(`Missing required field: ${field}`);
      }
    }

    for (const [field, fieldSchema] of Object.entries(schema.properties)) {
      if (field in input) {
        const value = input[field];
        const fs = fieldSchema as any;

        if (fs.type && typeof value !== fs.type) {
          errors.push(`Field ${field}: expected ${fs.type}, got ${typeof value}`);
        }

        if (fs.enum && !fs.enum.includes(value)) {
          errors.push(`Field ${field}: value ${value} not in enum [${fs.enum.join(', ')}]`);
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors: errors.length > 0 ? errors : undefined
  };
}

export class AdapterRegistry {
  private adapters: Map<string, AdapterDefinition> = new Map();
  private implementations: Map<string, Adapter> = new Map();

  /**
   * Register or update an adapter definition (and optional runtime implementation)
   */
  register(definition: AdapterDefinition, implementation?: Adapter): void {
    if (!definition.id || !definition.id.includes('.')) {
      throw new Error(`Invalid adapter ID: ${definition.id}. Expected format: {category}.{operation}`);
    }

    if (!definition.name || !definition.description) {
      throw new Error(`Adapter ${definition.id} missing name or description`);
    }

    if (!definition.implementation?.module || !definition.implementation?.version) {
      throw new Error(`Adapter ${definition.id} missing implementation details`);
    }

    this.adapters.set(definition.id, definition);
    if (implementation) {
      this.implementations.set(definition.id, implementation);
    }
  }

  /**
   * Register a runtime adapter implementation and ensure its metadata is in the registry.
   */
  registerImplementation(
    adapter: Adapter,
    definitionOverrides?: Partial<AdapterDefinition>
  ): void {
    const meta = adapter.metadata();
    if (!this.adapters.has(meta.id)) {
      const category = (meta.id.split('.')[0] || 'shell') as AdapterDefinition['category'];
      const schemas = adapter.schema();
      this.register({
        id: meta.id,
        name: meta.name,
        description: meta.name,
        category,
        inputSchema: schemas.input,
        outputSchema: schemas.output,
        policy: {
          cost: 1,
          maxExecutionMs: 30000,
          maxRetries: 1,
          deterministic: false,
        },
        accessControl: {},
        implementation: {
          module: meta.id,
          version: meta.version,
        },
        ...definitionOverrides,
      });
    }
    this.implementations.set(meta.id, adapter);
  }

  /**
   * Lookup runtime adapter implementation by ID
   */
  getImplementation(id: string): Adapter | null {
    return this.implementations.get(id) || null;
  }

  /**
   * Check if runtime implementation is registered
   */
  hasImplementation(id: string): boolean {
    return this.implementations.has(id);
  }

  /**
   * Lookup adapter by ID
   */
  lookup(id: string): AdapterDefinition | null {
    return this.adapters.get(id) || null;
  }

  /**
   * List adapters by category
   */
  listByCategory(category: string): AdapterDefinition[] {
    return Array.from(this.adapters.values())
      .filter(a => a.category === category);
  }

  /**
   * Validate input against adapter's input schema
   */
  validate(id: string, input: any): { valid: boolean; errors?: string[] } {
    const adapter = this.lookup(id);
    if (!adapter) {
      return {
        valid: false,
        errors: [`Adapter ${id} not found in registry`]
      };
    }

    return validateAgainstSchema(input, adapter.inputSchema);
  }

  /**
   * Validate output against adapter's output schema
   */
  validateOutput(id: string, output: any): { valid: boolean; errors?: string[] } {
    const adapter = this.lookup(id);
    if (!adapter) {
      return {
        valid: false,
        errors: [`Adapter ${id} not found in registry`]
      };
    }

    return validateAgainstSchema(output, adapter.outputSchema);
  }

  /**
   * List all registered adapters
   */
  listAll(): AdapterDefinition[] {
    return Array.from(this.adapters.values());
  }

  /**
   * Check if adapter is registered
   */
  exists(id: string): boolean {
    return this.adapters.has(id);
  }

  /**
   * Get adapter cost
   */
  getCost(id: string): number | null {
    const adapter = this.lookup(id);
    return adapter?.policy.cost ?? null;
  }

  /**
   * Get adapter max execution time
   */
  getMaxExecutionMs(id: string): number | null {
    const adapter = this.lookup(id);
    return adapter?.policy.maxExecutionMs ?? null;
  }

  /**
   * Get adapter by category and operation
   */
  getByOperation(category: string, operation: string): AdapterDefinition | null {
    return this.lookup(`${category}.${operation}`);
  }

  /**
   * Check if adapter requires approval
   */
  requiresApproval(id: string): boolean {
    const adapter = this.lookup(id);
    return adapter?.accessControl.requiresApproval ?? false;
  }

  /**
   * Get allowed agents for adapter (null = all agents)
   */
  getAllowedAgents(id: string): string[] | null {
    const adapter = this.lookup(id);
    return adapter?.accessControl.allowedAgents ?? null;
  }
}

/**
 * Factory: Create registry with v1 adapters pre-registered
 */
export function createV1Registry(): AdapterRegistry {
  const registry = new AdapterRegistry();

  // Shell adapters
  registry.register({
    id: 'shell.exec',
    name: 'Shell Execute',
    description: 'Execute shell command (restricted)',
    category: 'shell',
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string' },
        args: { type: 'array', items: { type: 'string' } },
        timeout: { type: 'number' }
      },
      required: ['command']
    },
    outputSchema: {
      type: 'object',
      properties: {
        stdout: { type: 'string' },
        stderr: { type: 'string' },
        exitCode: { type: 'number' }
      }
    },
    policy: {
      cost: 10,
      maxExecutionMs: 30000,
      maxRetries: 1,
      deterministic: false
    },
    accessControl: {
      requiresApproval: true
    },
    implementation: {
      module: 'adapters/shell/exec.ts',
      version: '1.0.0'
    }
  });

  // File adapters
  registry.register({
    id: 'file.read',
    name: 'File Read',
    description: 'Read file contents',
    category: 'file',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        encoding: { type: 'string', enum: ['utf8', 'binary'] }
      },
      required: ['path']
    },
    outputSchema: {
      type: 'object',
      properties: {
        data: { type: 'string' },
        size: { type: 'number' },
        mtime: { type: 'string' }
      }
    },
    policy: {
      cost: 2,
      maxExecutionMs: 5000,
      maxRetries: 3,
      deterministic: true
    },
    accessControl: {
      requiresApproval: false
    },
    implementation: {
      module: 'adapters/file/read.ts',
      version: '1.0.0'
    }
  });

  registry.register({
    id: 'file.write',
    name: 'File Write',
    description: 'Write to file',
    category: 'file',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        content: { type: 'string' },
        encoding: { type: 'string', enum: ['utf8', 'binary'] },
        mode: { type: 'number' }
      },
      required: ['path', 'content']
    },
    outputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        size: { type: 'number' },
        success: { type: 'boolean' }
      }
    },
    policy: {
      cost: 5,
      maxExecutionMs: 5000,
      maxRetries: 1,
      deterministic: true
    },
    accessControl: {
      requiresApproval: true
    },
    implementation: {
      module: 'adapters/file/write.ts',
      version: '1.0.0'
    }
  });

  // HTTP adapters
  registry.register({
    id: 'http.get',
    name: 'HTTP GET',
    description: 'HTTP GET request',
    category: 'http',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string' },
        headers: { type: 'object' },
        timeout: { type: 'number' }
      },
      required: ['url']
    },
    outputSchema: {
      type: 'object',
      properties: {
        status: { type: 'number' },
        headers: { type: 'object' },
        body: { type: 'string' },
        size: { type: 'number' }
      }
    },
    policy: {
      cost: 3,
      maxExecutionMs: 30000,
      maxRetries: 2,
      deterministic: false
    },
    accessControl: {
      requiresApproval: false
    },
    implementation: {
      module: 'adapters/http/get.ts',
      version: '1.0.0'
    }
  });

  // Model adapters
  registry.register({
    id: 'model.generate',
    name: 'Model Generate',
    description: 'Generate text via LLM',
    category: 'model',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string' },
        model: { type: 'string' },
        maxTokens: { type: 'number' }
      },
      required: ['prompt']
    },
    outputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string' },
        tokens: { type: 'number' },
        model: { type: 'string' }
      }
    },
    policy: {
      cost: 20,
      maxExecutionMs: 60000,
      maxRetries: 1,
      deterministic: false
    },
    accessControl: {
      requiresApproval: true
    },
    implementation: {
      module: 'adapters/model/generate.ts',
      version: '1.0.0'
    }
  });

  return registry;
}
