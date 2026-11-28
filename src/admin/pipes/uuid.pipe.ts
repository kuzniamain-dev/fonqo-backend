import { Injectable, type PipeTransform } from '@nestjs/common';
import { Errors } from '../../common/errors/app-error';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class UuidPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (typeof value !== 'string' || !UUID_PATTERN.test(value))
      throw Errors.notFound('Не вдалося знайти запис.');
    return value;
  }
}
