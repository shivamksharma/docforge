import {
  firebaseRuntimeConfig,
  type FirebaseRuntimeConfig,
} from "@/config/firebase";
import {
  createDisabledPublicTemplatesRepository,
  createFirebasePublicTemplatesRepository,
} from "@/services/firebase/publicTemplatesRepository";
import type { PublicTemplatesRepository } from "@/services/repositories/types";

/**
 * Selects the optional public template adapter from config. When Firebase or
 * the public-template service flag is off, returns a no-op repository so local
 * templates are unaffected and no SDK/network request happens.
 */
export function createPublicTemplatesRepository(
  config: FirebaseRuntimeConfig = firebaseRuntimeConfig
): PublicTemplatesRepository {
  if (
    !config.enabled ||
    config.webConfig === null ||
    !config.publicTemplatesEnabled
  ) {
    return createDisabledPublicTemplatesRepository();
  }
  return createFirebasePublicTemplatesRepository({ config });
}
