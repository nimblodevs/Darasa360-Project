import { TOKENS } from '../../common/constants/tokens.ts';

export const SIGNATURES_CONTRACT = TOKENS.SIGNATURES;

export * from './signatures.types.ts';
export * from './signatures.schema.ts';
export { SignatureStorageService } from './signature-storage.ts';
export {
  decodePngDataUrlOrBase64,
  processSignaturePng,
  type ProcessedSignatureResult,
} from './signature-processor.ts';
export { SignaturesRepository } from './signatures.repository.ts';
export { SignaturesService } from './signatures.service.ts';
export { SignaturesController } from './signatures.controller.ts';
export { SignaturesModule } from './signatures.module.ts';
