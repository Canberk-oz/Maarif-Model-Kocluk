// YKS yapısı: VARSAYIM. 2028 YKS için soru sayıları, süreler ve puanlama ÖSYM
// tarafından henüz açıklanmadı (Aralık 2026 itibarıyla). Aşağıdaki değerler son
// uygulanan yapıdır; 2028 kılavuzu yayımlandığında burası güncellenmelidir.
// Kaynaklar: SOURCES.md
window.EXAM = {
  status: 'varsayim',
  statusNote: '2028 YKS soru sayıları ve süreleri ÖSYM tarafından henüz açıklanmadı. Değerler son uygulanan yapıdır; uygulamada değiştirilebilir.',
  // Tarih de henüz açıklanmadı; YKS genellikle Haziran'ın ikinci yarısında yapılır.
  estimatedDate: '2028-06-17',
  wrongPenalty: 0.25, // 4 yanlış 1 doğruyu götürür
  sessions: [
    {
      id: 'tyt', name: 'TYT', minutes: 165,
      sections: [
        { id: 'tyt-tur', name: 'Türkçe', questions: 40, subjects: ['tur'] },
        { id: 'tyt-sos', name: 'Sosyal Bilimler', questions: 20, subjects: ['tar', 'ink', 'cog', 'fel', 'din'],
          split: { tar: 5, cog: 5, fel: 5, din: 5 } },
        { id: 'tyt-mat', name: 'Temel Matematik', questions: 40, subjects: ['mat'] },
        { id: 'tyt-fen', name: 'Fen Bilimleri', questions: 20, subjects: ['fiz', 'kim', 'biy'],
          split: { fiz: 7, kim: 7, biy: 6 } },
      ],
    },
    {
      id: 'ayt', name: 'AYT (SAY)', minutes: 180,
      sections: [
        { id: 'ayt-mat', name: 'Matematik', questions: 40, subjects: ['mat'] },
        { id: 'ayt-fen', name: 'Fen Bilimleri', questions: 40, subjects: ['fiz', 'kim', 'biy'],
          split: { fiz: 14, kim: 13, biy: 13 } },
      ],
    },
  ],
};
