import type { ValidationError } from '@nestjs/common';
import { AppError } from './app-error';

interface FieldIssue {
  field: string;
  constraints: string[];
}

function collect(errors: ValidationError[], parent: string, out: FieldIssue[]): void {
  for (const error of errors) {
    const field = parent ? `${parent}.${error.property}` : error.property;
    if (error.constraints) out.push({ field, constraints: Object.keys(error.constraints) });
    if (error.children?.length) collect(error.children, field, out);
  }
}

export function validationExceptionFactory(errors: ValidationError[]): AppError {
  const issues: FieldIssue[] = [];
  collect(errors, '', issues);
  return new AppError('validation_failed', 'Перевірте введені дані.', 422, issues);
}
