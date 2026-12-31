export function templatePresentationMedia(template, locale) {
  const englishCover = template?.cover_en?.url ? template.cover_en : null
  const englishVideo = template?.preview_video_en_url?.trim() || null
  return {
    cover: (locale === 'en' && englishCover) || template?.cover || null,
    preview_video_url: (locale === 'en' && englishVideo) || template?.preview_video_url || null,
  }
}
