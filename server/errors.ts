/** messageをそのまま画面に出せるエラー */
export class UserError extends Error {
  readonly code: string;
  readonly status: 400 | 404 | 409 | 502 | 503;
  constructor(message: string, code = 'invalid', status: UserError['status'] = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
