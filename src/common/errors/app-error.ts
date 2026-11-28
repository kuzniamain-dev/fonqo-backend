export class AppError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number = 400,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const Errors = {
  unauthorized: () => new AppError('unauthorized', 'Увійдіть, щоб продовжити.', 401),
  forbidden: () => new AppError('forbidden', 'У вас немає доступу до цієї дії.', 403),
  notFound: (message = 'Не вдалося знайти потрібний матеріал.') => new AppError('not_found', message, 404),
  conflict: (code: string, message: string) => new AppError(code, message, 409),
  invalid: (code: string, message: string, details?: unknown) => new AppError(code, message, 422, details),
  rateLimited: () => new AppError('rate_limited', 'Забагато спроб. Спробуйте трохи пізніше.', 429),
  internal: () =>
    new AppError('internal_error', 'Щось пішло не так на нашому боці. Спробуйте ще раз за мить.', 500),
};
