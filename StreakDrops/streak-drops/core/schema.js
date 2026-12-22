// Minimal JSON-Schema checks for tool arguments. Covers the subset the tools use:
// type, required, enum, minimum, maximum, items, properties. Messages follow Swiggy's
// documented style: a 400 starts with "Missing ..." or "Invalid ...".

function typeOk(type, v) {
  switch (type) {
    case 'string': return typeof v === 'string';
    case 'number': return typeof v === 'number' && Number.isFinite(v);
    case 'integer': return Number.isInteger(v);
    case 'boolean': return typeof v === 'boolean';
    case 'array': return Array.isArray(v);
    case 'object': return v !== null && typeof v === 'object' && !Array.isArray(v);
    default: return true;
  }
}

export function validate(schema, value, path = '') {
  if (!schema) return null;
  if (schema.type && !typeOk(schema.type, value)) {
    return `Invalid ${path || 'arguments'}: expected ${schema.type}`;
  }
  if (schema.enum && !schema.enum.includes(value)) {
    return `Invalid ${path}: must be one of ${schema.enum.join(', ')}`;
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) return `Invalid ${path}: must be at least ${schema.minimum}`;
    if (schema.maximum !== undefined && value > schema.maximum) return `Invalid ${path}: must be at most ${schema.maximum}`;
  }
  if (typeof value === 'string' && schema.minLength && value.trim().length < schema.minLength) {
    return `Invalid ${path}: cannot be empty`;
  }
  if (schema.type === 'array' && schema.items) {
    for (let i = 0; i < value.length; i++) {
      const err = validate(schema.items, value[i], `${path}[${i}]`);
      if (err) return err;
    }
  }
  if (schema.type === 'object' && schema.properties) {
    for (const key of schema.required || []) {
      if (value[key] === undefined || value[key] === null) return `Missing required parameter: ${path ? path + '.' : ''}${key}`;
    }
    for (const [key, sub] of Object.entries(schema.properties)) {
      if (value[key] !== undefined && value[key] !== null) {
        const err = validate(sub, value[key], path ? `${path}.${key}` : key);
        if (err) return err;
      }
    }
  }
  return null;
}
