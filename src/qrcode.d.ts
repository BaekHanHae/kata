declare module 'qrcode' {
  export function create(text: string): { segments: { data: { toString(): string } }[] }
  export function toDataURL(text: string, options?: { width?: number; margin?: number }): Promise<string>
}
