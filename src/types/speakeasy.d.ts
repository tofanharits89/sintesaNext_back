declare module "speakeasy" {
  export function totp(options: any): string;
  export function hotp(options: any): string;
  export const time: number;
  export default { totp: totp };
}
