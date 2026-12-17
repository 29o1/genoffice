# Komut satırı ve aracılar

Her kurulum, pencerenin kullandığı motorların aynısını süren bir `genoffice` komutuyla gelir — aynı ayrıştırıcılar, aynı yazıcı, aynı işleyici. Uygulamanın kaydettiği dosya ile komutun yazdığı dosya aynı dosyadır.

```sh
genoffice --help          # every command
genoffice guide slides    # the op reference, for writing your own
```

Tüm yüzey tek ekranda budur — her komut ne yaptığını söyleyen bir satırla, ardından genel seçenekler ve çıkış kodları:

![genoffice --help komutunun gerçek çıktısı: sürüm başlığı, tek satırlık açıklamasıyla her komut, genel seçenekler ve çıkış kodları](img/cli.png)

## Komutu edinme

macOS ve Windows komutu uygulama paketinin içinde sunar. Adıyla kullanmak için bir kez `genoffice install-cli` çalıştırın: paketli ikili dosyayı PATH'inizdeki bir dizine bağlar — macOS'ta Homebrew öneki olmayan `/usr/local/bin` dizinine (Homebrew'un kendi dizinlerine asla dokunulmaz), aksi halde kullanıcı bin dizininize — ya da Windows'ta kullanıcı `PATH`'inize.

## Bilinmeye değer komutlar

| Komut         | Ne yapar                                                                                                                                                                                                         |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `open`        | Bir belgeyi uygulamada açar; uygulama çalışmıyorsa başlatır.                                                                                                                                                     |
| `selection`   | Uygulama çalışırken kullanıcının o dosyada şu anda ne seçtiği — "bu" / "burası" için işaretçi. Dosyanın bulunduğu düzenleyiciye göre bir blok aralığı, bir sayfa aralığı, slayt öğeleri veya bir sayfa döndürür. |
| `convert`     | Uygulamanın kendi motorlarını kullanarak biçimler arasında dönüştürür.                                                                                                                                           |
| `create`      | Yapılandırılmış içerikten bir belge oluşturur.                                                                                                                                                                   |
| `render`      | İşleyicinin yerleştirdiği gibi sayfa başına bir PNG.                                                                                                                                                             |
| `pdf`         | Bir PDF'nin metin katmanını sayfa sayfa, uygulama süreci olmadan okur.                                                                                                                                           |
| `info`        | Bir belgenin meta verileri ve yapı özeti.                                                                                                                                                                        |
| `merge`       | Bir `.docx`, `.pptx` veya `.xlsx` şablonundaki `{{key}}` yer tutucularını doldurur.                                                                                                                              |
| `guide`       | Op başvurusu ve tasarım kılavuzları; yürütücünün doğruladığı tanımların aynısından üretilir — bu yüzden `apply` komutunun kabul ettiğinden sapamaz. `--json` her op'un şemasıyla birlikte döndürür.              |
| `install-cli` | `genoffice` komutunu `PATH`'e ekler.                                                                                                                                                                             |
| `mcp`         | Her komutu bir Model Context Protocol aracı olarak sunar. Bkz. **Bir kodlama aracısı bağlama**.                                                                                                                  |

## Düzenleme: docs, sheets, slides

`genoffice docs`, `genoffice sheet` ve `genoffice slides` komutlarının her biri önce bir alt komut alır — `read`, `apply`, `check` ve slides için `audit`, `render`, `replace` — ve uygulamanın kullandığı yazma yolundan geçer. Ortak bir sözcük dağarcığı paylaşırlar: bir **op** tek bir düzenlemedir, bir **spec** ise sırayla uygulanan op listesidir.

```sh
genoffice sheet read report.xlsx
genoffice slides apply deck.pptx --ops ops.json --dry-run
genoffice docs apply brief.docx --ops ops.json
```

`--dry-run` bir toplu işin ne yapacağını bildirir ve hiçbir şey yazmaz; bir spec'i yerine oturmadan önce denetlemenin ucuz yolu budur. Belge motorlarının kabul ettiği her düzenleme yerel olarak betiklenebilir ve doğrulanabilir.

## Model Context Protocol

`genoffice mcp` her komutu bir MCP aracı olarak sunar ve `genoffice mcp install <agent|all>` bunu bir kodlama aracısının kendi yapılandırmasına kaydeder. O taraf için bkz. **Bir kodlama aracısı bağlama**.

## Komutun yapmadıkları

Dosyayı okur ve yazar. Uygulama değildir: pencere yoktur ve uygulama içi güncelleme iletişim kutusu geçerli değildir. Etkileşimli düzenleme hâlâ pencerede yapılır; `genoffice render` pikselleri pencere olmadan verir ve `genoffice slides` bir sununun düzenini kendi başına denetler.
