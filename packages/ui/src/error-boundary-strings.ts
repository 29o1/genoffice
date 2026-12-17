import { normalizeLang, type Lang } from '@genoffice/i18n'

/** User-visible strings for the ErrorBoundary fallback. */
export interface ErrorBoundaryStrings {
  title: string
  description: string
  details: string
  retryLabel: string
  reloadLabel: string
}

/** Compact built-in fallback copy for every supported UI language. */
export const ERROR_BOUNDARY_STRINGS: Record<Lang, ErrorBoundaryStrings> = {
  zh: {
    title: '出了点问题',
    description: '此视图遇到了意外的渲染错误。你已保存的文件不受影响。',
    details: '详细信息',
    retryLabel: '重试',
    reloadLabel: '重新加载视图',
  },
  'zh-TW': {
    title: '發生了一些問題',
    description: '此檢視畫面發生未預期的轉譯錯誤。您已儲存的檔案不受影響。',
    details: '詳細資料',
    retryLabel: '重試',
    reloadLabel: '重新載入檢視',
  },
  en: {
    title: 'Something went wrong',
    description: 'This view hit an unexpected rendering error. Your saved files are unaffected.',
    details: 'Details',
    retryLabel: 'Try again',
    reloadLabel: 'Reload view',
  },
  ja: {
    title: '問題が発生しました',
    description:
      'このビューの描画中に予期しないエラーが発生しました。保存済みのファイルは影響を受けません。',
    details: '詳細',
    retryLabel: '再試行',
    reloadLabel: 'ビューを再読み込み',
  },
  ko: {
    title: '문제가 발생했습니다',
    description:
      '이 보기를 렌더링하는 중 예기치 않은 오류가 발생했습니다. 저장된 파일은 영향을 받지 않습니다.',
    details: '세부 정보',
    retryLabel: '다시 시도',
    reloadLabel: '보기 새로고침',
  },
  fr: {
    title: 'Une erreur s’est produite',
    description:
      'Cette vue a rencontré une erreur de rendu inattendue. Vos fichiers enregistrés ne sont pas affectés.',
    details: 'Détails',
    retryLabel: 'Réessayer',
    reloadLabel: 'Recharger la vue',
  },
  de: {
    title: 'Etwas ist schiefgelaufen',
    description:
      'In dieser Ansicht ist ein unerwarteter Darstellungsfehler aufgetreten. Ihre gespeicherten Dateien sind nicht betroffen.',
    details: 'Details',
    retryLabel: 'Erneut versuchen',
    reloadLabel: 'Ansicht neu laden',
  },
  es: {
    title: 'Algo salió mal',
    description:
      'Esta vista encontró un error de representación inesperado. Tus archivos guardados no se ven afectados.',
    details: 'Detalles',
    retryLabel: 'Reintentar',
    reloadLabel: 'Recargar vista',
  },
  pt: {
    title: 'Algo deu errado',
    description:
      'Esta visualização encontrou um erro de renderização inesperado. Seus arquivos salvos não foram afetados.',
    details: 'Detalhes',
    retryLabel: 'Tentar novamente',
    reloadLabel: 'Recarregar visualização',
  },
  it: {
    title: 'Qualcosa è andato storto',
    description:
      'Questa vista ha riscontrato un errore di rendering imprevisto. I tuoi file salvati non sono stati modificati.',
    details: 'Dettagli',
    retryLabel: 'Riprova',
    reloadLabel: 'Ricarica vista',
  },
  ru: {
    title: 'Что-то пошло не так',
    description:
      'При отображении этого представления произошла непредвиденная ошибка. Сохранённые файлы не пострадали.',
    details: 'Подробности',
    retryLabel: 'Повторить',
    reloadLabel: 'Перезагрузить представление',
  },
  ar: {
    title: 'حدث خطأ ما',
    description: 'واجه هذا العرض خطأ غير متوقع أثناء التصيير. الملفات المحفوظة لديك غير متأثرة.',
    details: 'التفاصيل',
    retryLabel: 'حاول مرة أخرى',
    reloadLabel: 'إعادة تحميل العرض',
  },
  he: {
    title: 'משהו השתבש',
    description: 'התצוגה הזו נתקלה בשגיאת רינדור בלתי צפויה. הקבצים השמורים שלך לא נפגעו.',
    details: 'פרטים',
    retryLabel: 'נסה שוב',
    reloadLabel: 'טען את התצוגה מחדש',
  },
  hi: {
    title: 'कुछ गलत हो गया',
    description:
      'इस दृश्य में एक अप्रत्याशित रेंडरिंग त्रुटि आई। आपकी सहेजी गई फ़ाइलें प्रभावित नहीं हुई हैं।',
    details: 'विवरण',
    retryLabel: 'फिर से कोशिश करें',
    reloadLabel: 'दृश्य फिर से लोड करें',
  },
  th: {
    title: 'เกิดข้อผิดพลาดบางอย่าง',
    description:
      'มุมมองนี้เกิดข้อผิดพลาดในการแสดงผลที่ไม่คาดคิด ไฟล์ที่คุณบันทึกไว้ไม่ได้รับผลกระทบ',
    details: 'รายละเอียด',
    retryLabel: 'ลองอีกครั้ง',
    reloadLabel: 'โหลดมุมมองใหม่',
  },
  vi: {
    title: 'Đã xảy ra lỗi',
    description:
      'Chế độ xem này gặp lỗi hiển thị ngoài dự kiến. Các tệp đã lưu của bạn không bị ảnh hưởng.',
    details: 'Chi tiết',
    retryLabel: 'Thử lại',
    reloadLabel: 'Tải lại chế độ xem',
  },
  id: {
    title: 'Terjadi kesalahan',
    description:
      'Tampilan ini mengalami kesalahan render yang tidak terduga. File yang Anda simpan tidak terpengaruh.',
    details: 'Detail',
    retryLabel: 'Coba lagi',
    reloadLabel: 'Muat ulang tampilan',
  },
  ms: {
    title: 'Berlaku ralat',
    description:
      'Paparan ini mengalami ralat pemaparan yang tidak dijangka. Fail yang anda simpan tidak terjejas.',
    details: 'Butiran',
    retryLabel: 'Cuba lagi',
    reloadLabel: 'Muat semula paparan',
  },
  tr: {
    title: 'Bir şeyler ters gitti',
    description:
      'Bu görünüm beklenmeyen bir işleme hatasıyla karşılaştı. Kaydedilen dosyalarınız etkilenmedi.',
    details: 'Ayrıntılar',
    retryLabel: 'Tekrar dene',
    reloadLabel: 'Görünümü yeniden yükle',
  },
  pl: {
    title: 'Coś poszło nie tak',
    description:
      'Ten widok napotkał nieoczekiwany błąd renderowania. Twoje zapisane pliki nie zostały zmienione.',
    details: 'Szczegóły',
    retryLabel: 'Spróbuj ponownie',
    reloadLabel: 'Załaduj widok ponownie',
  },
  nl: {
    title: 'Er is iets misgegaan',
    description:
      'Deze weergave is een onverwachte weergavefout tegengekomen. Je opgeslagen bestanden zijn niet aangetast.',
    details: 'Details',
    retryLabel: 'Probeer opnieuw',
    reloadLabel: 'Weergave herladen',
  },
  cs: {
    title: 'Něco se pokazilo',
    description:
      'Toto zobrazení narazilo na neočekávanou chybu vykreslování. Vaše uložené soubory nebyly ovlivněny.',
    details: 'Podrobnosti',
    retryLabel: 'Zkusit znovu',
    reloadLabel: 'Znovu načíst zobrazení',
  },
  hu: {
    title: 'Valami hiba történt',
    description:
      'Ez a nézet váratlan megjelenítési hibába ütközött. A mentett fájlok nem érintettek.',
    details: 'Részletek',
    retryLabel: 'Újrapróbálkozás',
    reloadLabel: 'Nézet újratöltése',
  },
}

/** Resolve the fallback copy from `document.documentElement.lang`. */
export function activeErrorBoundaryStrings(): ErrorBoundaryStrings {
  const lang = typeof document !== 'undefined' ? document.documentElement.lang : ''
  return ERROR_BOUNDARY_STRINGS[normalizeLang(lang)]
}
