/**
 * Acil durum kartları.
 *
 * Hayat söz konusuyken adımları bir dil modeline yazdırmak doğru değil: küçük
 * model bir adımı atlayabilir ya da uydurabilir. Bu kartlar sabittir; internet
 * yokken aynen okunur, internet varken Claude'a kaynak olarak verilir.
 *
 * Özetlenen kaynaklar (Aralık 2026'da okundu):
 *  - Resuscitation Council UK, First Aid / Adult BLS / Paediatric BLS 2025
 *  - MEB İlk Yardım ve Eğitici Eğitim Merkezi, İlk Yardım Uygulamaları
 *  - NHS: yanık, ateşli havale, yılan ısırığı, inme, zehirlenme, sıcak çarpması
 *  - AFAD ve MEB afet eğitimi (deprem, yangın)
 * Kaynaklar çeliştiğinde 2025 kılavuzu esas alındı (örneğin turnike gevşetilmez,
 * ateşli havalede çocuk suya sokulmaz).
 *
 * Bu kartlar ilk yardım eğitiminin ve 112'nin yönlendirmesinin yerine geçmez.
 */

/**
 * Acil numaralar bilgisayarın bulunduğu ülkeye göre (Windows saat dilimi).
 * CADOR_COUNTRY=tr ya da uz ile elle seçilebilir. Bilinmeyen ülkede 112 kalır:
 * cep telefonlarında çoğu ülkede yerel acil servise bağlar.
 */
const NUMBERS = {
  tr: { call: "Hemen 112'yi arayın.", gas: 'Doğalgaz arıza için 187’yi de arayın.', poison: 'Ulusal Zehir Danışma hattı 114’ü de arayabilirsiniz.' },
  uz: { call: "Hemen 112'yi ya da doğrudan ambulans için 103'ü arayın.", gas: 'Gaz arıza için 104’ü de arayın.', poison: '' },
  other: { call: "Hemen 112'yi ya da bulunduğunuz ülkenin ambulans numarasını arayın.", gas: 'Yerel gaz arıza hattını da arayın.', poison: '' },
}
export function emergencyNumbers(zone = Intl.DateTimeFormat().resolvedOptions().timeZone, country = process.env.CADOR_COUNTRY) {
  return NUMBERS[country] ?? NUMBERS[/^(Europe|Asia)\/Istanbul$|^Turkey$/.test(zone) ? 'tr' : /^Asia\/(Tashkent|Samarkand)$/.test(zone) ? 'uz' : 'other']
}

const CPR = [
  '112 ile hoparlörden konuşun, varsa şok cihazı getirtin.',
  'Sırtüstü yatırın; göğsün ortasına bir elinizin topuğunu, üstüne diğer elinizi koyun.',
  'Kollarınız dik, 5-6 santim derinlikte, dakikada 100-120 hızla, saniyede yaklaşık iki kez bastırın; her basıdan sonra göğsün tam kalkmasına izin verin.',
  'Eğitiminiz varsa 30 basıda bir 2 soluk verin; yoksa hiç durmadan yalnızca bastırın.',
  'Şok cihazı gelince açın ve sesli komutlarına uyun.',
  'Yardım gelene ya da kişi normal nefes alana kadar bırakmayın.',
]

export const CARDS = [
  {
    id: 'bebek-tikanma',
    title: 'Bebekte boğaza cisim kaçması (1 yaş altı)',
    match: /bebe.*(boğul|tıkan|kaçt|takıl|yutt)/i,
    steps: [
      'Bebek güçlü öksürüyor ya da ağlıyorsa dokunmayın, izleyin.',
      'Öksüremiyorsa kolunuzun üzerine yüzüstü, başı gövdesinden aşağıda olacak şekilde yatırın; çenesinden destekleyin.',
      'Kürek kemiklerinin arasına elinizin topuğuyla 5 kez vurun.',
      'Çıkmadıysa sırtüstü çevirin, göğsün ortasına 5 kez bası yapın. Bebekte karına bası yapılmaz.',
      '5 sırt vuruşu ve 5 göğüs basısını sırayla sürdürün. Görmediğiniz cismi parmakla aramayın.',
      'Bilinci kapanırsa kalp masajı ve solunuma başlayın, 112 hattını açık tutun.',
    ],
  },
  {
    id: 'cocuk-kalp',
    title: 'Çocuk ya da bebek nefes almıyor',
    match: /(çocu|bebe|yavru|kızım|oğlum|torun).*(nefes al(mı|amı)|kalbi dur|kalp masaj|tepki verm|bilinci (yok|kapalı))/i,
    steps: [
      '112 ile hoparlörden konuşun.',
      'Sert zemine sırtüstü yatırın, başını hafifçe geriye alıp çenesini kaldırın.',
      'Önce 5 soluk verin; her solukta göğsün yükseldiğini görün. Bebekte ağzınızla ağız ve burnu birlikte kapatın.',
      'Göğsün alt yarısına, göğüs derinliğinin üçte biri kadar, dakikada 100-120 hızla 30 bası yapın. Bebekte iki parmak ya da iki başparmak, çocukta tek elin topuğu yeter.',
      '30 basıda bir 2 soluk vererek sürdürün. Soluk veremiyorsanız aralıksız bastırın.',
      'Yardım gelene ya da normal nefes alana kadar bırakmayın.',
    ],
  },
  {
    id: 'tikanma',
    title: 'Boğaza cisim ya da lokma kaçması',
    match: /boğaz(ın|ım|)[a-zçğıöşü]* .*(kaç|takıl|tıkan)|lokma|heimlich|hava ?yolu tıkan|solunum yolu tıkan|yemek.*(tıkan|boğul)/i,
    steps: [
      'Öksürebiliyorsa öksürmesini söyleyin, vurmayın, yanında kalın.',
      'Konuşamıyor ve öksüremiyorsa öne eğin, kürek kemiklerinin arasına elinizin topuğuyla en çok 5 kez vurun.',
      'Çıkmadıysa arkasına geçin; yumruğunuzu göbekle göğüs kemiği arasına koyun, diğer elinizle kavrayıp içe ve yukarı doğru en çok 5 kez bastırın.',
      '5 sırt vuruşu ve 5 karın basısını sırayla sürdürün. Ağzına körlemesine parmak sokmayın.',
      'Gebede ve çok kilolu kişide karın yerine göğse bastırın.',
      'Bilinci kapanırsa yere yatırıp kalp masajına başlayın.',
      'Cisim çıksa bile karın basısı yapıldıysa doktora gösterin.',
    ],
  },
  {
    id: 'kalp-durmasi',
    title: 'Bilinci yok, normal nefes almıyor',
    match: /nefes al(mı|amı)|kalp masaj|kalbi dur|kalp durma|temel yaşam|suni solunum|yapay solunum|nabz?ı? yok|bilinci (yok|kapalı|kapandı)|tepki verm[ie]/i,
    first: 'Omuzlarına dokunup seslenin. Yanıt vermiyor ve normal nefes almıyorsa, hırıltılı ya da iç çeker gibi nefes de buna dahil, kalbi durmuş sayın.',
    steps: [...CPR, 'Normal nefes alıyorsa yan yatırın, nefesini sürekli izleyin.'],
  },
  {
    id: 'kalp-krizi',
    title: 'Kalp krizi şüphesi, göğüs ağrısı',
    match: /kalp kriz|göğ(üs|sü|sün|süm)[a-zçğıöşü]* .*(ağrı|sıkış|bask)|göğüs ağrı|kalp spazm/i,
    steps: [
      'Rahat bir konumda oturtun ya da yatırın, hareket ettirmeyin, sakinleştirin.',
      'Sıkan giysileri gevşetin.',
      'Kendisine doktorun yazdığı dilaltı ilacı varsa almasına yardım edin.',
      "Aspirine alerjisi yoksa 112 görevlisine aspirin çiğnetip çiğnetmeyeceğinizi sorun.",
      'Yanından ayrılmayın, arabayla kendiniz götürmeye kalkmayın.',
      'Bilinci kapanır ve normal nefes almazsa hemen kalp masajına başlayın: göğsün ortasına, 5-6 santim, saniyede yaklaşık iki kez.',
    ],
  },
  {
    id: 'inme',
    title: 'İnme (felç) şüphesi',
    match: /\binme\b|felç|yüzü (kay|eğil)|ağzı (kay|eğil)|(kolu|bacağı).*(tutm|uyuş).*|konuşması (bozul|peltek)/i,
    steps: [
      'Gülmesini isteyin: yüzün bir yanı düşüyor mu? İki kolunu kaldırsın: biri düşüyor mu? Konuşması bozuk mu?',
      'Tek bir belirti bile varsa inme sayın; geçse bile 112 gelmelidir.',
      'Belirtilerin başladığı saati not edin, tedavi buna bağlıdır.',
      'Yiyecek, içecek ve ilaç vermeyin; aspirin de vermeyin.',
      'Başı hafif yüksekte yatırın. Bilinci kapalı ama nefes alıyorsa yan çevirin.',
      'Normal nefes almıyorsa kalp masajına başlayın.',
    ],
  },
  {
    id: 'kanama',
    title: 'Ağır kanama',
    match: /kanam|kanıyor|kan kayb|turnike|kan fışkır|damar[ıi]? kes|(parma[kğ]|kol|baca[kğ]|\bel|uzuv)[a-zçğıöşü]* (koptu|kopan|kopma)/i,
    not: /burn|burun|diş/i,
    steps: [
      'Temiz bir bezle yaranın üzerine güçlü ve sürekli bastırın; elinizi kaldırıp bakmayın.',
      'Bez ıslanırsa kaldırmadan üzerine yenisini koyun, bastırmayı sürdürün.',
      'Batan cismi çıkarmayın, çevresinden bastırın.',
      'Kol ya da bacaktaki kanama bastırmayla durmuyorsa turnike uygulayın: yaranın 5-7 santim üstüne, eklem üzerine değil, geniş bir bantla, kanama durana kadar sıkın.',
      'Turnike saatini yazın. Turnikeyi gevşetmeyin ve çıkarmayın; onu yalnızca sağlık ekibi açar.',
      'Sırtüstü yatırın, üzerini örtün, yiyecek içecek vermeyin.',
      'Kopan parçayı temiz nemli beze sarın, kapalı torbaya koyun, torbayı buzlu suya yerleştirin; doğrudan buza değdirmeyin.',
    ],
  },
  {
    id: 'burun-kanamasi',
    title: 'Burun kanaması',
    calm: true,
    match: /burun .*kan|burnu.*kan/i,
    steps: [
      'Oturtun, başını hafifçe öne eğin; geriye yatırmayın.',
      'Burun kanatlarını 10-15 dakika hiç bırakmadan sıkın, ağzından nefes alsın.',
      '15 dakikada durmuyorsa, çok fazlaysa ya da başa darbe sonrası olduysa 112’yi arayın.',
    ],
  },
  {
    id: 'atesli-havale',
    title: 'Çocukta ateşli havale',
    match: /ateşli havale|(çocu|bebe).*(havale|nöbet|kasıl)|(havale|nöbet).*(çocu|bebe)/i,
    steps: [
      'Başladığı saate bakın.',
      'Çevresindeki sert cisimleri kaldırın, başının altına yumuşak bir şey koyun.',
      'Tutmaya, kasılmayı durdurmaya çalışmayın; ağzına hiçbir şey sokmayın.',
      'Soğuk suya sokmayın.',
      'Kasılma bitince yan yatırın, nefesini kontrol edin.',
      'İlk kez oluyorsa, 5 dakikadan uzun sürdüyse, yineliyorsa ya da kendine gelmiyorsa 112 gelmelidir.',
    ],
  },
  {
    id: 'nobet',
    title: 'Sara nöbeti',
    match: /sara|epilepsi|nöbet geçir|havale|kasıl(ıyor|dı)/i,
    steps: [
      'Başladığı saate bakın.',
      'Çevresindeki tehlikeli eşyaları kaldırın, başının altına yumuşak bir şey koyun.',
      'Tutmayın, çenesini açmaya çalışmayın, ağzına hiçbir şey koymayın, bir şey koklatmayın.',
      'Kasılma bitince yan yatırın, sıkan giysileri gevşetin, nefesini kontrol edin.',
      '5 dakikadan uzun sürerse, yinelerse, yaralandıysa ya da ilk nöbetiyse 112 gelmelidir.',
      'Normal nefes almıyorsa kalp masajına başlayın.',
    ],
  },
  {
    id: 'elektrik',
    title: 'Elektrik çarpması',
    match: /elektrik.*(çarp|kapıl|akım)|akıma kapıl|ceryan|cereyan çarp/i,
    steps: [
      'Dokunmayın! Önce elektriği şalterden ya da sigortadan kesin.',
      'Kesemiyorsanız kuru bir zeminde durup kuru tahta gibi yalıtkan bir cisimle teması ayırın. Yüksek gerilimde hiç yaklaşmayın, 112 ve elektrik dağıtım arızayı bekleyin.',
      'Akım kesildikten sonra bilincine ve nefesine bakın; normal nefes almıyorsa hemen kalp masajına başlayın, şok cihazı isteyin.',
      'Yanık varsa, elektriğin kesildiğinden emin olduktan sonra temiz bezle örtün.',
      'Kendini iyi hissetse bile mutlaka hastanede görülmelidir.',
    ],
  },
  {
    id: 'yanik',
    title: 'Yanık',
    match: /yanık|yandı|haşlan|kaynar su|üzerine .*(yağ|çay|su) dök|asit dök/i,
    not: /ışık|lamba|sigorta yan|motor yan/i,
    steps: [
      'Yanan kişiyi durdurun, yere yatırıp yuvarlayın ya da battaniyeyle örtün.',
      'Yanığı 20 dakika serin, akan suyun altında tutun; buz kullanmayın.',
      'Yüzük, saat ve giysileri şişme başlamadan çıkarın; deriye yapışanı çekmeyin.',
      'Temiz streç film ya da yapışmayan temiz bezle gevşekçe örtün.',
      'Yoğurt, diş macunu, yağ, krem sürmeyin; su toplayan yerleri patlatmayın.',
      'Kimyasal döküldüyse giysiyi çıkarıp en az 20 dakika bol suyla yıkayın.',
      'Yanık büyükse, derinse, yüz, el, eklem ya da genital bölgedeyse, kimyasal ya da elektrikle olduysa 112 gelmelidir.',
    ],
  },
  {
    id: 'gaz',
    title: 'Karbonmonoksit, gaz ya da duman zehirlenmesi',
    match: /karbonmonoksit|soba.*zehir|şofben|gaz (kaça|sızınt|koku|zehir)|doğalgaz.*(kok|kaça)|duman(dan)? .*(zehir|boğul)|mangal.*zehir/i,
    steps: [
      'Kendinizi tehlikeye atmayın; ortam doluysa içeri girmeyin, itfaiye için de 112 deyin.',
      'Kapı ve pencereleri açın, kişiyi hemen temiz havaya çıkarın.',
      'Gaz kokusu varsa düğmeye, fişe, telefona içeride dokunmayın, ateş yakmayın; vanayı kapatın. {gas}',
      'Bilinci açıksa yarı oturur konumda tutun, hareket ettirmeyin.',
      'Bilinci kapalı ama nefes alıyorsa yan yatırın; normal nefes almıyorsa kalp masajına başlayın.',
      'Aynı ortamda olan herkes, iyi hissetse bile muayene edilmelidir.',
    ],
  },
  {
    id: 'zehirlenme',
    title: 'Zehirlenme',
    match: /zehirlen|çamaşır suyu iç|deterjan iç|ilaç (içti|içmiş|yuttu)|aşırı doz|tuz ruhu|mantar.*(ye|zehir)/i,
    steps: [
      '{poison}',
      'Kusturmayın; süt, tuzlu su ya da başka bir şey içirmeyin.',
      'Ağzında kalan maddeyi tükürtün, ağzını suyla çalkalatın.',
      'Deriye bulaştıysa giysiyi çıkarıp 15-20 dakika bol suyla yıkayın.',
      'Ne aldığını, ne kadar ve saat kaçta aldığını öğrenin; kutusunu sağlık ekibine verin.',
      'Bilinci kapalı ama nefes alıyorsa yan yatırın; normal nefes almıyorsa kalp masajına başlayın.',
    ],
  },
  {
    id: 'alerjik-sok',
    title: 'Ağır alerji (alerjik şok)',
    match: /anafilak|alerjik şok|alerji.*(nefes|şiş|boğul)|(dili|dudağı|boğazı|yüzü) .*şiş/i,
    steps: [
      'Kendi adrenalin kalemi varsa uyluğunun dış yanına hemen uygulayın; giysi üzerinden yapılabilir.',
      'Yatırın; nefesi darsa bacakları uzatılmış biçimde oturtun. Ayağa kaldırmayın.',
      'Tetikleyeni uzaklaştırın; arı iğnesi görünüyorsa çıkarın.',
      '5 dakikada düzelmezse ve ikinci kalem varsa diğer bacağa uygulayın.',
      'Normal nefes almıyorsa kalp masajına başlayın.',
    ],
  },
  {
    id: 'yilan',
    title: 'Yılan ısırması',
    match: /yılan/i,
    steps: [
      'Sakinleştirin, yatırın, hareket ettirmeyin.',
      'Isırılan kol ya da bacağı kıpırdatmadan sabit tutun.',
      'Yüzük, saat ve sıkan giysileri çıkarın.',
      'Yarayı kesmeyin, emmeyin; turnike, sıkı sargı ve buz uygulamayın.',
      'Yılanı yakalamaya çalışmayın; uzaktan rengini ve desenini aklınızda tutun.',
      'Normal nefes almıyorsa kalp masajına başlayın.',
    ],
  },
  {
    id: 'akrep-ari',
    title: 'Akrep ya da arı sokması',
    calm: true,
    match: /akrep|arı sok|arı ısır|böcek sok/i,
    steps: [
      'Arı iğnesi görünüyorsa çıkarın, bölgeyi suyla yıkayın.',
      'Yüzük ve saati çıkarın, beze sarılı soğuk uygulayın.',
      'Yarayı kesmeyin, emmeyin, turnike yapmayın.',
      'Nefes darlığı, yüzde ya da dilde şişme, yaygın döküntü, bayılma varsa ya da ağız içinden soktuysa hemen 112’yi arayın.',
      'Akrep sokmasında, özellikle çocukta, belirti hafif olsa da hastaneye gidilmelidir.',
    ],
  },
  {
    id: 'isirik',
    title: 'Köpek ya da kedi ısırması',
    calm: true,
    match: /köpek (ısır|sald)|kedi (ısır|tırmal)|kuduz/i,
    steps: [
      'Yarayı hemen bol su ve sabunla, yaklaşık 15 dakika yıkayın.',
      'Kanıyorsa temiz bezle bastırın, temiz bezle örtün.',
      'Küçük olsa bile aynı gün sağlık kuruluşuna gidin: kuduz ve tetanos aşısı gerekebilir.',
      'Ağır kanama ya da yüz, boyun yarası varsa 112’yi arayın.',
    ],
  },
  {
    id: 'sicak-carpmasi',
    title: 'Sıcak çarpması',
    match: /sıcak çarp|güneş çarp|sıcaktan .*(bayıl|fenalaş)/i,
    steps: [
      'Hemen gölgeye ya da serin bir yere alın, fazla giysilerini çıkarın.',
      'Beklemeden soğutun: soğuk suyla ıslatın, yelpazeleyin; olabiliyorsa boyuna kadar soğuk suya sokun.',
      'Bilinci açıksa ve kusmuyorsa yudum yudum su verin.',
      'Şaşkınlık, nöbet ya da bilinç kaybı varsa hayati tehlikedir; 112 gelene kadar soğutmayı sürdürün.',
      'Bilinci kapalı ama nefes alıyorsa yan yatırın; normal nefes almıyorsa kalp masajına başlayın.',
    ],
  },
  {
    id: 'donma',
    title: 'Donma ve vücut ısısının düşmesi',
    match: /donma|dondu|donmuş|hipotermi|vücut ısısı düş/i,
    not: /ekran|bilgisayar|program|uygulama|boru|yazılım/i,
    steps: [
      'Rüzgârdan ve soğuktan uzaklaştırın, altına battaniye serin.',
      'Islak giysileri nazikçe çıkarın, kuru giysi ve battaniyeyle sarın.',
      'Bilinci açıksa ılık, şekerli içecek verin; alkol vermeyin.',
      'Donan yeri ovmayın, ateşe ya da sıcak suya tutmayın, kabarcıkları patlatmayın.',
      'Titremesi durduysa, uykuluysa ya da şaşkınsa durum ağırdır; 112 gelmelidir.',
    ],
  },
  {
    id: 'suda-bogulma',
    title: 'Suda boğulma',
    match: /(suda|denizde|havuzda|gölde) .*(boğul|bat)|suya düş/i,
    steps: [
      'Eğitiminiz yoksa suya girmeyin; can simidi, ip ya da uzun bir şey uzatın.',
      'Sudan çıkınca nefesine bakın. Normal nefes almıyorsa önce 5 soluk verin.',
      'Sonra 30 kalp basısı ve 2 soluk olarak sürdürün; soluk veremiyorsanız aralıksız bastırın.',
      'Göğsünü kurulayıp şok cihazını takın. Midesindeki suyu çıkarmaya çalışmayın.',
      'Islak giysilerini çıkarıp üzerini örtün. Düzelse bile hastaneye gitmelidir.',
    ],
  },
  {
    id: 'kirik',
    title: 'Kırık, çıkık, burkulma',
    match: /kırık|kırıldı|çıkık|burkul/i,
    not: /ekran|telefon|cam|boru|makine|parça|link|bağlantı|kapı/i,
    steps: [
      'Hareket ettirmeyin, düzeltmeye ya da yerine oturtmaya çalışmayın.',
      'Bulduğunuz konumda, alt ve üst eklemi de içine alacak şekilde sabitleyin.',
      'Yüzük ve saati çıkarın; beze sarılı soğuk uygulayın.',
      'Kemik görünüyorsa üzerine bastırmadan temiz bezle örtün, kanamayı çevresinden durdurun.',
      'Kalça, uyluk, omurga ya da baş yaralanmasında kıpırdatmadan 112’yi bekleyin.',
    ],
  },
  {
    id: 'kaza',
    title: 'Düşme, trafik kazası, baş ve omurga yaralanması',
    match: /trafik kaza|kaza (yap|geçir|oldu)|yüksekten düş|merdivenden düş|iskeleden düş|başını (çarp|vur)|kafa(sını|ya) .*(çarp|darbe|vur)|omurga|boyun (kır|yaral)|ağır yaral/i,
    steps: [
      'Önce çevreyi güvene alın: trafik, elektrik, düşebilecek cisimler.',
      'Yangın ya da çökme tehlikesi yoksa yerinden oynatmayın; başını ve boynunu elinizle sabit tutun.',
      'Ağır kanamayı bastırarak durdurun.',
      'Üzerini örtün, yiyecek içecek vermeyin, konuşarak bilincini izleyin.',
      'Bilinci kapalı ve normal nefes almıyorsa, boyun yaralanması olsa bile kalp masajına başlayın.',
      'Başa darbeden sonra kusma, uyku hali, şaşkınlık ya da nöbet olursa 112 gelmelidir.',
    ],
  },
  {
    id: 'seker',
    title: 'Kan şekeri düşmesi',
    match: /şeker(i|im)? (düş|koma)|kan şekeri düş|hipoglisemi/i,
    steps: [
      'Bilinci açık ve yutabiliyorsa hemen şeker verin: 3-4 küp şeker ya da yarım bardak meyve suyu.',
      '15 dakikada düzelmezse yineleyin.',
      'Düzelince hafif bir şey yedirin.',
      'Bilinci kapalıysa ağzına hiçbir şey vermeyin, yan yatırın.',
    ],
  },
  {
    id: 'bayilma',
    title: 'Bayılma',
    match: /bayıl|baygın|kendinden geç/i,
    steps: [
      'Seslenin ve nefesine bakın. Yanıt vermiyor ve normal nefes almıyorsa kalp masajına başlayın: göğsün ortasına, 5-6 santim, saniyede yaklaşık iki kez.',
      'Normal nefes alıyorsa sırtüstü yatırın, ayaklarını 30 santim kaldırın, sıkan giysileri gevşetin.',
      'Kusarsa ya da bir dakikada kendine gelmezse yan yatırın.',
      'Tam kendine gelmeden yiyecek içecek vermeyin, hemen ayağa kaldırmayın.',
      'Göğüs ağrısı, yaralanma, nöbet, gebelik ya da şeker hastalığı varsa 112 gelmelidir.',
    ],
  },
  {
    id: 'enkaz',
    title: 'Enkaz altında kalmak',
    match: /enkaz|göçük/i,
    steps: [
      'Sakin kalın, enerjinizi koruyun; ağzınızı ve burnunuzu bezle örtün, toz kaldırmayın.',
      'Çakmak ya da kibrit yakmayın.',
      'Boruya ya da duvara düzenli aralıklarla vurun; düdük varsa çalın. Bağırmayı, ses duyunca yapın.',
      'Telefonunuz varsa 112’ye kısa mesaj ve konum gönderin, pilini koruyun.',
      'Dışarıdaysanız enkaza girmeyin; ses duyduğunuz yeri ekiplere bildirin.',
    ],
  },
  {
    id: 'deprem',
    title: 'Deprem',
    match: /deprem/i,
    not: /kaç büyüklü|nerede oldu|son deprem|yönetmeli|tarih/i,
    calm: true,
    steps: [
      'Sarsıntı sürerken: çökün, sağlam bir masa ya da eşyanın yanında kapanın, başınızı koruyun ve tutunun.',
      'Pencere, dolap ve asılı eşyadan uzak durun. Merdivene, balkona ve asansöre koşmayın.',
      'Dışarıdaysanız bina, direk ve duvarlardan uzaklaşın. Araçtaysanız açık bir yerde durun.',
      'Sarsıntı bitince gaz, su ve elektriği kapatın, ateş yakmayın, merdivenle çıkın, toplanma alanına gidin.',
      'Artçı sarsıntılara hazırlıklı olun, hasarlı binaya girmeyin.',
      'Yaralı ya da mahsur kalan varsa 112’yi arayın; yoksa hattı meşgul etmeyin, mesajla haberleşin.',
    ],
  },
  {
    id: 'yangin',
    title: 'Yangın',
    match: /yangın (çıktı|var|başla|sırasında|anında|olursa)|alev al|tutuştu/i,
    steps: [
      'Herkesi uyarın ve hemen çıkın; eşya için geri dönmeyin. Asansör kullanmayın.',
      'Duman varsa eğilerek ya da sürünerek ilerleyin, ağzınızı nemli bezle kapatın.',
      'Kapıyı açmadan elinizin tersiyle yoklayın; sıcaksa açmayın.',
      'Çıkarken kapıları kapatın. Çıkamıyorsanız kapı altını ıslak bezle tıkayın, pencereden yardım isteyin.',
      'Yağ ve elektrik yangınına su dökmeyin.',
      'Giysiniz tutuşursa durun, yere yatın, yuvarlanın.',
    ],
  },
]

const SOURCE = 'Kaynak: Resuscitation Council UK 2025, MEB İlk Yardım Merkezi, NHS ve AFAD rehberleri.'

/**
 * Mesleki sözler: "yangın tesisatı", "kırık boru metrajı", "donma koruma kablosu".
 * İçinde yaralı bir insan yoksa kart açılmaz.
 */
const WORK =
  /hakediş|metraj|şartname|montaj|tesisat|keşif|proje|poz\b|teklif|fatura|sipariş|kaç adet|kablosu|dolab|sprink|algılama|ihbar|söndürme sistem|damper|vana|pompa|yönetmelik|elektrik işler|gaz söndürme|dosya|rapor|ışıklar|lamba|ekran/i
const HURT = /işçi|adam|kişi|biri(ne|si|)\b|yaral|kanıyor|nefes al|bilinc|çarptı|bayıl|ilk ?yardım|ne yapma|imdat|yardım et/i

/** Söze en uygun kart; sıra özelden genele doğrudur. */
export const cardFor = (text) => (WORK.test(text) && !HURT.test(text) ? null : (CARDS.find((c) => c.match.test(text) && !(c.not?.test(text) ?? false)) ?? null))

const stepsOf = (card, n) => card.steps.map((s) => s.replace('{gas}', n.gas).replace('{poison}', n.poison).trim()).filter(Boolean)

/** Sesli okunacak hâli. Acil kartlar her zaman 112 ile başlar. */
export function speakCard(card) {
  const n = emergencyNumbers()
  return `${card.calm ? '' : `${n.call} `}${card.first ? `${card.first} ` : ''}${stepsOf(card, n).join(' ')}`
}

/** Modele ve ekrana verilen hâli. */
export const cardText = (card) => {
  const n = emergencyNumbers()
  return `### ACİL DURUM KARTI: ${card.title}\n${card.calm ? '' : `0. ${n.call}\n`}${card.first ? `${card.first}\n` : ''}${stepsOf(card, n).map((s, i) => `${i + 1}. ${s}`).join('\n')}\n${SOURCE}`
}
