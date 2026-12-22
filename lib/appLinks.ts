/**
 * Where a friend who does not have Kinlo yet is sent to get it.
 *
 * ONE place to change. Today only the preview APK exists, so the default is
 * the GitHub release download. After the Play Store / App Store launch, set
 * EXPO_PUBLIC_KINLO_DOWNLOAD_URL to the store page (or a redirect page that
 * picks the store by device). No code change needed.
 */
export const PREVIEW_APK_URL =
  'https://github.com/Mithilesh9mk/kinlo-app/releases/download/v1.0.0-preview.2/Kinlo-preview-1.0.0.apk';

export function getAppDownloadUrl(): string {
  const configured = (process.env.EXPO_PUBLIC_KINLO_DOWNLOAD_URL || '').trim();
  return /^https:\/\//i.test(configured) ? configured : PREVIEW_APK_URL;
}
