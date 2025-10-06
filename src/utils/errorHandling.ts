import logger from "../config/logger.js";

type ErrorConfig = { message: string; suggestion: string; recoverable: boolean; retryable: boolean };

export const ERROR_MESSAGES: Record<string, ErrorConfig> = {
  VALIDATION_ERROR: { message: "Silakan periksa input Anda dan coba lagi", suggestion: "Pastikan semua kolom yang wajib diisi telah terisi dengan benar", recoverable: true, retryable: false },
  MISSING_REQUIRED_FIELD: { message: "Beberapa informasi yang diperlukan tidak lengkap", suggestion: "Silakan isi semua kolom yang wajib diisi dan coba lagi", recoverable: true, retryable: false },
  INVALID_INPUT: { message: "Informasi yang diberikan tidak valid", suggestion: "Silakan periksa format input Anda dan coba lagi", recoverable: true, retryable: false },
  AUTHENTICATION_FAILED: { message: "Autentikasi gagal", suggestion: "Silakan login kembali untuk melanjutkan", recoverable: true, retryable: false },
  TOKEN_EXPIRED: { message: "Sesi Anda telah berakhir", suggestion: "Silakan login kembali untuk melanjutkan", recoverable: true, retryable: false },
  PERMISSION_DENIED: { message: "Anda tidak memiliki izin untuk melakukan tindakan ini", suggestion: "Hubungi administrator jika Anda yakin ini adalah kesalahan", recoverable: false, retryable: false },
  NETWORK_ERROR: { message: "Masalah koneksi jaringan", suggestion: "Silakan periksa koneksi internet Anda dan coba lagi", recoverable: true, retryable: true },
  CONNECTION_TIMEOUT: { message: "Koneksi timeout", suggestion: "Server membutuhkan waktu terlalu lama untuk merespons. Silakan coba lagi", recoverable: true, retryable: true },
  SERVER_UNAVAILABLE: { message: "Layanan sementara tidak tersedia", suggestion: "Silakan coba lagi dalam beberapa saat", recoverable: true, retryable: true },
  DATABASE_ERROR: { message: "Terjadi kesalahan database", suggestion: "Silakan coba lagi. Jika masalah berlanjut, hubungi dukungan", recoverable: true, retryable: true },
  RECORD_NOT_FOUND: { message: "Item yang diminta tidak ditemukan", suggestion: "Item mungkin telah dihapus atau dipindahkan", recoverable: false, retryable: false },
  DUPLICATE_ENTRY: { message: "Item ini sudah ada", suggestion: "Silakan gunakan nama atau identifier yang berbeda", recoverable: true, retryable: false },
  MESSAGE_NOT_FOUND: { message: "Pesan tidak ditemukan", suggestion: "Pesan mungkin telah dihapus", recoverable: false, retryable: false },
  CONVERSATION_NOT_FOUND: { message: "Percakapan tidak ditemukan", suggestion: "Percakapan mungkin telah dihapus atau Anda tidak memiliki akses", recoverable: false, retryable: false },
  MESSAGE_SEND_FAILED: { message: "Gagal mengirim pesan", suggestion: "Silakan periksa koneksi Anda dan coba lagi", recoverable: true, retryable: true },
  RECIPIENT_NOT_FOUND: { message: "Penerima tidak ditemukan", suggestion: "Silakan periksa nama pengguna atau ID penerima", recoverable: true, retryable: false },
  FILE_TOO_LARGE: { message: "File terlalu besar", suggestion: "Silakan pilih file yang lebih kecil (maksimal 10MB)", recoverable: true, retryable: false },
  INVALID_FILE_TYPE: { message: "Tipe file tidak didukung", suggestion: "Silakan pilih format file yang didukung", recoverable: true, retryable: false },
  RATE_LIMIT_EXCEEDED: { message: "Terlalu banyak permintaan", suggestion: "Silakan tunggu sebentar sebelum mencoba lagi", recoverable: true, retryable: true },
  INTERNAL_SERVER_ERROR: { message: "Terjadi kesalahan yang tidak terduga", suggestion: "Silakan coba lagi. Jika masalah berlanjut, hubungi dukungan", recoverable: true, retryable: true },
  UNKNOWN_ERROR: { message: "Terjadi kesalahan", suggestion: "Silakan coba lagi atau hubungi dukungan jika masalah berlanjut", recoverable: true, retryable: true },
};

export function createUserFriendlyError(errorType: string, customMessage: string | null = null, context: Record<string, any> = {}) {
  const errorConfig = ERROR_MESSAGES[errorType] || ERROR_MESSAGES.UNKNOWN_ERROR;
  const error = { success: false, error: { type: errorType, message: customMessage || errorConfig.message, suggestion: errorConfig.suggestion, recoverable: errorConfig.recoverable, retryable: errorConfig.retryable, timestamp: new Date().toISOString(), ...context } };
  logger.warn(`User-friendly error: ${errorType}`, { message: error.error.message, context, recoverable: errorConfig.recoverable, retryable: errorConfig.retryable });
  return error;
}

export function createUserFriendlySuccess(data: any, message = "Operation completed successfully") {
  return { success: true, message, data, timestamp: new Date().toISOString() };
}

export async function retryOperation<T = any>(operation: () => Promise<T> | T, options: any = {}): Promise<T> {
  const { maxRetries = 3, baseDelay = 1000, maxDelay = 10000, backoffFactor = 2, retryCondition = (_e: any) => true } = options;
  let lastError: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try { return await operation(); } catch (error: any) {
      lastError = error;
      if (attempt === maxRetries || !retryCondition(error)) break;
      const delay = Math.min(baseDelay * Math.pow(backoffFactor, attempt), maxDelay);
      logger.info(`Retrying operation in ${delay}ms (attempt ${attempt + 1}/${maxRetries})`, { error: error?.message, attempt: attempt + 1, maxRetries, delay });
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

export function isRetryableError(error: any): boolean {
  if (error?.type && ERROR_MESSAGES[error.type]) return ERROR_MESSAGES[error.type].retryable;
  const retryablePatterns = [/network/i, /timeout/i, /connection/i, /unavailable/i, /temporary/i, /rate.?limit/i];
  const errorMessage = error?.message || error?.toString() || "";
  return retryablePatterns.some((pattern) => pattern.test(errorMessage));
}

export function getUserFriendlyErrorMessage(error: any) {
  if (error?.error?.type && ERROR_MESSAGES[error.error.type]) return error;
  if (error?.type && ERROR_MESSAGES[error.type]) return createUserFriendlyError(error.type, error.message);
  const errorMessage = error?.message || error?.toString() || "Unknown error";
  if (/network|connection|fetch/i.test(errorMessage)) return createUserFriendlyError("NETWORK_ERROR");
  if (/timeout/i.test(errorMessage)) return createUserFriendlyError("CONNECTION_TIMEOUT");
  if (/auth|token|unauthorized|forbidden/i.test(errorMessage)) return createUserFriendlyError("AUTHENTICATION_FAILED");
  if (/validation|invalid|required/i.test(errorMessage)) return createUserFriendlyError("VALIDATION_ERROR");
  if (/database|sql|query/i.test(errorMessage)) return createUserFriendlyError("DATABASE_ERROR");
  return createUserFriendlyError("UNKNOWN_ERROR", errorMessage);
}

export { ERROR_MESSAGES as _ERROR_MESSAGES_ALIAS }; // keep tree-shaking behavior stable if used elsewhere

