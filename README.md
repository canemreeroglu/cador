# C·A·D·O·R

Windows için Türkçe konuşan kişisel sesli asistan. "Hey Cador" deyin; dinler,
yanıtlar ve bilgisayarınızda iş yapar. Arayüzü bir web sayfasıdır (React, Three.js),
beyni Claude Code'dur; internet kesilince bu bilgisayardaki yerel modele geçer.

*Turkish-speaking personal voice assistant for Windows. A fork of
[jarvis](https://github.com/adewaskar/jarvis) that also adapts the desktop pilot
and the interface of [Open Ultron](https://github.com/codeWithNitish01/OpenUltron).
UI and docs are in Turkish; the original English guide is in
[docs/JARVIS-README.md](docs/JARVIS-README.md).*

## Neler yapar

- **Yalnızca sahibini dinler.** Ses kilidi (WeSpeaker) açıkken başkasının sesi yok sayılır.
- **Yedi arka plan ajanı:** mühendislik, borsa, hakediş, teknoloji, dünya, gündem, sistem.
- **Ekranı okur, fare ve klavye kullanır.** Silme, gönderme, ödeme gibi düğmelerde önce sorar;
  parola alanına yazmaz; fareyi oynatınca ya da iki kez Esc'e basınca durur.
- **İnternetsiz çalışır:** yerel konuşma tanıma (Whisper), yerel model (Ollama), kendi
  belgelerinizden ve Türkçe Vikipedi'den arama. Bu dosyalar ayrıca kurulur.
- **İlk yardım:** acil sözlerde modeli beklemeden önce numarayı, sonra adımları söyler.
- **Telefon köprüsü, el hareketleri, kamera, Outlook ve claude.ai bağlantıları.**
- **Üç görünüm:** sinir küresi, insansı hologram, klasik reaktör (H tuşu).

## Kurulum

Windows 10/11, Claude aboneliği, Edge ya da Chrome gerekir.

1. Klasörü kalıcı bir yere koyun, `Kurulum.bat` dosyasını çalıştırın. Eksikse Node.js, Git ve
   Claude Code'u kurar; giriş yapmanızı ister.
2. Masaüstündeki **Cador** simgesiyle açın.

Elle: `npm install`, ardından `Cador.bat`. Kullanım kılavuzu: [OKU-BENI.txt](OKU-BENI.txt).

> `Cador.bat` Cador'a dosya, komut ve program izni verir (`JARVIS_ALLOW_WRITES=1`).
> Yalnızca okumasını isterseniz o satırı silin. Parola, anahtar ve tarayıcı profili
> klasörleri her durumda kapalıdır ([bridge/policy.mjs](bridge/policy.mjs)).

## Geliştirme

```bash
npm test          # testler
npm run build     # tür denetimi ve derleme
CADOR_DEV=1 npm start
```

| Klasör | İçerik |
|---|---|
| `bridge/` | Beyin, ajanlar, bilgi bankası, ses kilidi, ekran ve fare |
| `src/` | Arayüz ve ses döngüsü |
| `test/` | Testler |

Kendinizi `CADOR_HOME` içindeki `profil.txt` dosyasında bir iki cümleyle tanıtın; asistan ve
ajanlar ona göre davranır. Hafıza, ses izi ve ayarlar bu klasörde değil, `CADOR_HOME` içindedir
(varsayılan `%USERPROFILE%\.cador`); depoya girmez.

## Lisans ve emeği geçenler

Kod **MIT** ([LICENSE](LICENSE)). Open Ultron'dan uyarlanan parçalar **Apache 2.0**
([licenses/](licenses)); hangi dosyalar olduğu NOTICE içinde yazar.

- [jarvis](https://github.com/adewaskar/jarvis), © 2026 Aditya Dewaskar, MIT
- [Open Ultron](https://github.com/codeWithNitish01/OpenUltron), © 2026 Nitish, Apache 2.0
- Baş taraması: Lee Perry-Smith (Infinite Realities), CC BY 3.0; değiştirilmiş biçimde gösterilir
- Ses tanıma modeli: WeSpeaker ResNet34-LM, CC BY 4.0
- Müzik: Kevin MacLeod (incompetech.com), CC BY 4.0

Cador bu projelerden bağımsızdır; Marvel, Anthropic ya da adı geçen projelerle resmî bağı yoktur.
