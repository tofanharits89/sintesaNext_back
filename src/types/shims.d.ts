declare module 'morgan' {
  import { RequestHandler } from 'express';
  namespace morgan {
    function token(name: string, callback: (req: any, res: any) => string): void;
  }
  function morgan(format: string, options?: { stream?: any }): RequestHandler;
  export = morgan;
}

// csrf-csrf has built-in TypeScript definitions

declare module 'compression' {
  import { Request, Response } from 'express';
  import { RequestHandler } from 'express';
  interface CompressionOptions {
    level?: number;
    threshold?: number | string;
    filter?: (req: Request, res: Response) => boolean;
    chunkSize?: number;
    windowBits?: number;
    memLevel?: number;
  }
  interface Compression {
    (options?: CompressionOptions): RequestHandler;
    filter: (req: Request, res: Response) => boolean;
  }
  const compression: Compression;
  export = compression;
}
