# MyNet：2 台をつなぐ仮想 NIC と IPv4 スタック

**Status:** 実装済み（2026-12-11）。MyNet カード、カーネルのドライバ、MyOS の IPv4 スタック、
NET_* サービスとそのプログラムの規範。

関連:

- [MyNet で学ぶネットワーク](../learn/mynet-network-path.md)：1 つの frame の道のりの解説
- コースの第 13 章「ネットワーク」（`docs/atlas/pages/learn-network/`、文書マップと一緒に公開）：
  ping 1 回を実際の記録で追う
- 文書マップの流れ「ping を 1 回」（`docs/atlas/flows/ping.md`）
- `runtime/MyEmulator/docs/execution-contracts.md` の MyNet：カードのレジスタの細則
- `contracts/myos/net-args.contract.mln`：サービスの記録と `NetError`

## 1. 何をつなぐか

MyNet は、1 台のホストの上で動く 2 台の MyComputer を Ethernet でつなぐ。管理者の権限も
ブリッジの設定も要らない。カード（エミュレータ）は frame の中身を見ず、Ethernet、ARP、IPv4、
ICMP echo、UDP は MyOS が話す。

```text
        MyComputer A (10.0.0.1)                   MyComputer B (10.0.0.2)
app     ip / ping / udp                           ip / ping / udp
lib     MyStdLib hosted/net: net.ping_send ...    (the same)
        OS_CALL NET_INFO ... NET_UDP_CLOSE        (the same)
os      MyOS src/net: IPv4 stack, its thread      (the same)
kernel  MyKernel net_device: ring of 16 frames    (the same)
emu     MyNet card: 4 registers, RX FIFO of 32    (the same)
                  |                                         |
                  +<------ one Ethernet frame = one ------->+
                           host UDP datagram
                     127.0.0.1:9001 <-> 127.0.0.1:9002
```

| 部分 | どこ | 何をする |
| --- | --- | --- |
| カード | `runtime/MyEmulator/src/machine/net.rs`（定数は `src/constants.rs`、フラグは `src/cli.rs`） | 4 つのレジスタ、受信の列、UDP の線、pcap |
| ドライバ | `system/MyKernel/src/io/net.unsafe.mln`（namespace `net_device`）、`src/kernel/irq_dispatch.unsafe.mln` | 送る。割り込みから 16 枠のリングへ移す。背圧 |
| スタック | `system/MyOS/src/net/`（`net.unsafe.mln` とプロトコルごとのファイル） | アドレス、スレッド、ARP、IPv4、ICMP echo、UDP |
| サービス | `contracts/myos/services.contract.mln`、`contracts/myos/net-args.contract.mln`、`system/MyOS/src/net/syscall.unsafe.mln` | `NET_INFO` から `NET_UDP_CLOSE` まで |
| ライブラリ | `toolchain/MyStdLib/hosted/net.unsafe.mln`（namespace `net`） | プログラムから呼ぶ関数 |
| プログラム | `system/MyOS/user/apps/ip.mln`、`ping.mln`、`udp.mln` | `/bin` の `ip`、`ping`、`udp` |

## 2. 無いもの

- TCP、DNS、DHCP（アドレスは MAC から決める。§5.2）
- ルータ：10.0.0.0/24 の外へは送れない
- ループバック：自分のアドレスへ送ると Unreachable
- IP の断片化と組み立て、IP option、IPv6
- ICMP の echo 以外。エラーの ICMP も送らない
- IPv4 のブロードキャストとマルチキャストの受信
- カード 2 枚以上、POSIX の socket
- TAP、ブリッジ、NAT による外の LAN や Internet。実在の NIC、PCI、virtio-net のまね

## 3. カード（MyEmulator）

### 3.1 線

点と点をつなぐ 1 本の線である。1 つの Ethernet frame（宛先 MAC から payload の終わりまで。
preamble、SFD、FCS は無い）を、そのまま 1 つのホストの UDP データグラムにして、決まった 1 つの
相手（`--net-udp-peer`）へ送る。独自の header は付けないので、pcap にもテストの bytes にも
そのまま使える。UDP がデータグラムを落としたり、順を変えたりすれば、それは線の上で frame が
落ちたのと同じで、カードは補わない。

- 受け取るのは相手のアドレス（IP とポートが同じ）から来たデータグラムだけ。ほかは数えて捨てる。
- 0 B と 1518 B を超えるものは数えて捨てる（1519 B の受け皿で受けるので、大きすぎるものは
  切られずに分かる）。1〜13 B のものは列に入れ、判断はゲストに任せる。

### 3.2 レジスタ

レジスタは必要なだけに絞って 4 つにした。どのコマンドも `NET_CMD` への書き込みの中で終わる
ので、忙しい状態が無く、送りと受け取りが `NET_ADDR` と `NET_LEN` を共有できる。MAC アドレス
も、レジスタ 2 つで読ませる代わりに、コマンドで RAM に書かせる。

| アドレス | レジスタ | 読み書き | 意味 |
| --- | --- | --- | --- |
| `0x24000130` | `NET_CMD` | W（読むと 0） | 1 = TX、2 = RX、3 = MAC。ほかの値は `ERROR` |
| `0x24000134` | `NET_STATUS` | R / W1C | bit 0 `LINK_UP`（線がある）、bit 1 `RX_READY`（受信の列が空でない）、bit 2 `RX_OVERRUN`（残る：列が満杯で frame を捨てた）、bit 3 `ERROR`（残る：コマンドが失敗した。ホストが送るのを断った時も）。1 を書くと bit 2 と 3 が消える。bit 0 と 1 への書き込みは何もしない |
| `0x24000138` | `NET_ADDR` | R/W | 次のコマンドが使う RAM の物理アドレス |
| `0x2400013C` | `NET_LEN` | R/W | 書く：TX の長さか、RX の受け皿の大きさ。読む：受信の列の先頭の frame の長さ。空なら 0 |

`NET_LEN` は UART の data レジスタと同じく、読みと書きで意味が違う。レジスタは語でだけ
読み書きでき、バイトで触ると fault になる。

### 3.3 コマンド

どのコマンドも、失敗すれば `ERROR` を立てて、ほかは何も変えない。frame を送らず、列から
外さず、RAM に書かない。`ERROR` と `RX_OVERRUN` はゲストが 1 を書くまで残り、あとのコマンドが
成功しても消えない。

- **TX（1）**：`NET_ADDR` からの `NET_LEN` B を 1 つの frame として送る。線があり、
  14 ≤ `NET_LEN` ≤ 1518 で、その範囲が RAM の中にあること。ホストへの `send_to` は 1 回で、
  断られるか短く送られれば `ERROR`。送り終えて戻るので、バッファはすぐまた使える。送っても
  割り込みは立たない。
- **RX（2）**：受信の列の先頭の frame を `NET_ADDR` に写し、列から外す。列が空でなく、
  frame が `NET_LEN` B に収まり、`NET_ADDR` からの `NET_LEN` B が全部 RAM であること（frame が
  埋める分だけではない）。だめなら frame は先頭に残る。
- **MAC（3）**：MAC アドレスの 6 B を `NET_ADDR` に書く（`NET_LEN` は見ない）。
- ほかの値：`ERROR`。

アドレスは SSD と同じく RAM の物理アドレスだけで、MMU を通らず、VRAM や MMIO には届かない。
足して桁があふれる範囲も断る。

### 3.4 受信の列と割り込み

受け取った frame は 32 個までの列（FIFO）に着いた順に入る。列が満杯なら新しい frame を捨て、
`RX_OVERRUN` を立てて数える。

列に frame を入れたサービス点ごとに、割り込みの原因 bit 10（`IRQ_CAUSE_NET = 1 << 10`）を
立てる。列が空でなかった時も立てる。だから「原因を ack してから、`RX_READY` が消えるまで
読む」ハンドラは frame を取りこぼさない。ack のあとに来た frame が、もう一度立てるからである。
すでに列にある frame のために立て直すことは無く、送った時と、捨てた frame のためには立てない。
`--timeline` は 1 回の割り込みを、立っている原因のうち最初のものの名前で 1 つだけ記す。順は
`irq mouse`、`irq keyboard`、`irq timer`、`irq disk`、`irq serial`、`irq net` なので、`irq net`
と記されるのは、それより前の原因が同時に立っていない時である。タイマーの tick と同じサービス点で
立てば `irq timer` になる。

### 3.5 ホスト側

ソケットは nonblocking の `std::net::UdpSocket` で、connect せず、スレッドを持たない。run loop の
デバイスのサービス点（CPU が 1000 命令走るごとと、WFI で待つ間に起きるたび）で、1 回に 32 個まで
データグラムを取り出す。

CPU が WFI で待つ間、run loop はタイマーの次の tick まで（最長 4 ms）眠るが、ネットワークが
あればソケットでも待つ（`poll(2)`）。`poll` は ms 単位なので、1 ms に満たない端は普通に眠る。
だから frame は 1 ms 以内に眠りを終わらせ、タイマーの tick は遅れない。ネットワークが無ければ、
これまでどおりの眠りである。

### 3.6 起動とフラグ

| フラグ | 意味 |
| --- | --- |
| `--net-udp-bind <ip:port>` | このカードのソケット。`--net-udp-peer` と組で使う |
| `--net-udp-peer <ip:port>` | frame を送る相手。受け取るのもここからだけ |
| `--net-mac <aa:bb:cc:dd:ee:ff>` | MAC アドレス。省くと `02:00:00:00:HH:LL`（`HHLL` は実際に bind したポート。ポート 0 でも使える） |
| `--net-pcap <path>` | 送った frame と列に入れた frame を pcap に書く |
| `--title <text>` | ウィンドウの題（既定は `MyEmulator Display`）。2 台を見分けるため。headless では何もしない |

アドレスは IP とポートで書く（`127.0.0.1:9001`、`[::1]:9001`）。ホスト名は取らない。
次は、機械が走る前に起動のエラーになる。

- bind と peer の片方だけ。bind と peer が無いのに `--net-mac` か `--net-pcap` がある。
- bind と peer で IPv4 と IPv6 が混ざる。
- peer のポートが 0、または peer が 0.0.0.0、ブロードキャスト、マルチキャストのアドレス
  （データグラムがそこから来ることは無い）。peer が bind と同じアドレスなのは許す。
  ゲストが自分の frame を聞くループバックの栓になる。
- MAC の形が悪い、マルチキャスト（ブロードキャストを含む）、全部 0（ネットワークの無い
  カードが読む値）。
- bind に失敗した（`Error: --net-udp-bind 127.0.0.1:9001: Address already in use (os error 98)`
  など）。pcap のファイルを作れない。

起動すると `Network: mac 02:00:00:00:00:01, udp 127.0.0.1:9001 -> 127.0.0.1:9002` を
1 行出す（`--control-stdio` では stderr）。

既定の MAC はポートだけから作るので、同じポート番号の 2 台（2 台のホスト、または 2 つの
ループバックアドレス）は同じ MAC になる。そういう 2 台には `--net-mac` が要る。MyOS は MAC の
最後のバイトで自分のアドレスを決める（§5.2）ので、MyOS の 2 台には、最後のバイトが違い、
`00` でも `ff` でもない MAC が要る。

`--control-stdio` では、ゲストは要求に答えている間しか走らない。`machine.run {"ms": N}`
（N は 1〜2000）はゲストを N ms の実時間走らせ、それまでに終えた命令の数を
`{"instructions": …}` で返す。2 台を同時に動かすテストは、待つ間これで両方を走らせる。
`session.hello` の capabilities に載っている。

### 3.7 数えるものと記録

カードは送り受けした frame と bytes、捨てた理由（受信の列のあふれ、相手でない送り主、
悪い長さ）、ゲストが頼んだのに断ったコマンド、ソケットのエラーを数える。ネットワークが
あれば、終わる時に stderr へ出す。走りがエラーで終わった時も出し、`--control-stdio` では
stdin が閉じた時に出す。

```text
=== MyNet (mac 02:00:00:00:00:01, udp 127.0.0.1:9001 -> 127.0.0.1:9002) ===
  tx 12 frames, 948 bytes; rx 9 frames, 768 bytes
  dropped: 0 rx overrun, 0 foreign peer, 0 bad length
  errors: 0 dma (refused commands), 0 socket
```

`--net-pcap` は古典的な pcap（バージョン 2.4、snaplen 65535、`LINKTYPE_ETHERNET`）を書く。
header は起動時に書くので、空の記録も読める。送った frame と列に入れた frame（`tx_frames` と
`rx_frames` の数だけ）を、ホストの実時間（µs）と一緒に、通るたびに 1 つずつ書くので、
機械が走っている間も `tcpdump -r` で読める。書けなくなれば、警告を 1 度出して記録だけをやめる。
`--io-stats` は、WFI の眠りのうち frame が終わらせた数も出す。

### 3.8 ネットワークが無い時

`--net-udp-bind` と `--net-udp-peer` が無ければ、カードは線の切れたカードとして読める。
`LINK_UP` は 0、受信の列はいつも空、TX と RX は `ERROR`、MAC は 6 つの 0 を書く。眠り方も
これまでどおりで、ほかに変わるものは無い。

## 4. ドライバ（MyKernel の `net_device`）

`system/MyKernel/src/io/net.unsafe.mln`。OS の `net` とぶつからないよう、namespace は
`net_device` にした。MyKernel は MyOS を import しない。レジスタの定数はエミュレータの
`constants.rs` と同じでなければならない。

| 関数 | 何をする |
| --- | --- |
| `link_up()` | `LINK_UP` を読む。MyOS は起動時にこれでネットワークを始めるか決める |
| `read_mac(out)` | MAC コマンドでカーネルのバッファに写させ、6 B を `out` に写す。ネットワークが無ければ 0 |
| `send(addr, len)` | frame を 1 つ送る |
| `drain_hw()` | 割り込みから、カードの frame をリングへ移す |
| `pending()`、`frame_addr()`、`frame_len()`、`pop()` | OS のネットワークのスレッドがリングを読む |
| `counters()` | `rx_frames`、`tx_frames`、`device_overruns`、`device_errors` |

`MAX_FRAME = 1518` は、header の 14 B、payload の 1500 B、余りの 4 B（VLAN tag の場所）で、
FCS は無い。

**送る。** `send` は割り込みを止めて、前のコマンドが残した `ERROR` を消し（数える）、
`NET_ADDR`、`NET_LEN`、`NET_CMD = 1` を書いて、`ERROR` を見る。`ERROR` はどのコマンドにも共通
なので、割り込みの中の受け取りと混ざらないよう、コマンドの手順はいつも割り込みを止めて行う。
カードが断れば false を返し、`device_errors` に数える。アドレスはカーネルのメモリの物理
アドレスで、カーネルのメモリは同じアドレスに写っているので、そのまま渡せる。

**リング。** 16 枠 × 1518 B と、枠ごとの長さ。先頭（`g_head`）と数（`g_count`）で持つ。
書くのは `drain_hw` だけで、`(g_head + g_count) % 16` の枠にしか書かない。読むのは OS の
ネットワークのスレッドだけで、先頭の枠を読み、処理し終えてから `pop` する。だから処理中の
枠が上書きされることは無い。1〜13 B の frame もリングに入り、スタックが捨てる。

**受け取る。** 割り込みの原因が bit 10 なら、`irq_dispatch` は原因を ack してから
`drain_hw` を呼び、`KernelSignal::NET` を通知する。`drain_hw` は、カードが報告した
`RX_OVERRUN` を `device_overruns` に数えて消し、`RX_READY` の間、空いた枠へ `NET_CMD = 2`
（受け皿 1518 B）で写させる。コマンドが失敗したら（起こらないはずだが）止まり、回り続けない。
CPU が待機していたなら、ディスパッチャはその場でネットワークのスレッドに切り替える。

**背圧。** リングが満杯なら、`drain_hw` は写さずに戻り、frame はカードに残る。カードの列も
満杯になると、カードは新しい frame を捨てて `RX_OVERRUN` を立て、割り込みは立てない。
1 回の割り込みで出す RX コマンドは 16 個までで、リングが満杯の間は 0 個になる。満杯の時に
読み続けて捨てていては、frame を速く送り続ける相手が CPU を割り込みの中に閉じ込めてしまう。
`pop` は割り込みを止めて先頭を進め、続けて `drain_hw` を呼ぶ。カードに残った frame の割り込み
は、リングが満杯の間に一度立ったきりで、新しい frame が来なければもう立たないので、空いた枠
にはここで引き取る。frame はカードの中でだけ失われ、その数は `device_overruns` に報告の回数で
残る。

**通知のビット。** スレッドの通知のビットは 1 組で、3 つの族が分け合う。
アプリの transport の `TransportSignal` が 1、2、4、OS の `ProcessSignal` が 8、16、2048
（`NET`）、カーネルの `KernelSignal` が 32 から 1024（`NET` は 1024）。次に足すものは 4096。

## 5. スタック（MyOS の `system/MyOS/src/net/`）

### 5.1 ファイル

| ファイル | 何をする |
| --- | --- |
| `endian.unsafe.mln` | `Bytes`（メモリの `length` B の見え方）と big-endian の読み書き。メモリに触るのはこのファイルだけ。外を読めば 0、外への書き込みは何もしない |
| `checksum.mln` | Internet checksum（RFC 1071）と UDP の擬似 header |
| `ethernet.mln`、`arp.mln`、`ipv4.mln`、`icmp.mln`、`udp.mln` | 分解と組み立て。分解はどの欄を読む前にも長さを確かめ、だめな理由を `Result` で返す。組み立ては、受け皿に収まらなければ何も書かずに 0 を返す。デバイスには触らない。持つ状態は `ipv4.mln` の Identification の数（`g_identification`）だけ |
| `net.unsafe.mln`（namespace `net`） | 状態、スレッド、サービスの本体 |
| `syscall.unsafe.mln`（namespace `net_syscall`） | OS_CALL の境界（§6） |

プロトコルのファイルは pointer を持たない普通の MyLang で、渡された `Bytes` を `slice` と `from`
で狭めて使うだけで、広げない。`Bytes` は普通の struct なので、これは言語が止めるのではなく、
これらのファイルがそう書かれているということである（`endian.unsafe.mln` の注のとおり）。
読み書きはどれも `endian` が範囲を確かめる（外を読めば 0）ので、分解の誤りが frame の外を
読むことは無い。

### 5.2 アドレス

DHCP は無い。機械は自分を 10.0.0.N/24 と呼び、N はカードの MAC の最後のバイトである。
02:00:00:00:00:01 は 10.0.0.1、02:00:00:00:00:02 は 10.0.0.2 で、`make run-net` とテストは
この 2 つを使う。N が 0 か 255（ネットワーク自身とブロードキャスト）ならネットワークは無く、
起動のログがその理由を 1 行で言う。

送れる相手は 10.0.0.0/24 の、.0 でも .255 でもない、自分以外のホストだけである。それ以外への
`NET_PING` と `NET_UDP_SEND` は、何も送らずにすぐ `Unreachable` を返す。

### 5.3 起動

`system/MyOS/src/boot/main.unsafe.mln` がネットワークを始める。

- `net_device.link_up()` が false なら `net: no network` を 1 行出して終わる。
- そうでなければ `net.init()` が MAC を読み、アドレスを決めて
  `net: eth0 mac 02:00:00:00:00:01 inet 10.0.0.1/24` を出す。MAC がアドレスにならなければ、
  `net: eth0 mac 02:00:00:00:00:ff gives 10.0.0.255 (10.0.0.N, N the MAC's last byte), which names no host: no network` のように理由を言う。
- 続けて `net.run` を 16 KiB のスタックのカーネルスレッドとして始める。始められなければ
  `net.down()` でネットワークを止め（どのサービスも `NoNetwork` を答える）、
  `kernel: no task slot for the network: no network` を出す。スレッドが無いと、誰も ARP に
  答えず、ping の待ちも終わらないからである。

### 5.4 ネットワークのスレッド

`net.run` は次を繰り返す。

1. `KernelSignal::NET` を arm する。見ている間に来た frame の通知も残る。
2. リングの frame を 4 つまで処理する（`FRAMES_PER_PASS`）。1 つずつ割り込みを止めて
   `receive` し、返事は frame がまだ枠にある間に送り終えてから `pop` する。
3. タイマーを見る（`run_timers`、§5.8）。
4. リングが空なら、次の期限か `NET` の通知まで `scheduler.await_notification` で眠る。
   空でなければ眠らずに 1 へ戻る。`pop` がカードから引き取った frame は通知を立てないからである。

1 回に 4 つまでなのは、送り続ける相手がいても、ARP の問い直し、ping の期限、UDP の受信の
期限を止めないためである。`pop` が空いた枠に次の frame を引き取るので、相手が送り続ける限り
リングは空にならない。

1 度に眠るのは長くても 2^20 tick（1 ms の tick で約 17 分）である（`LONGEST_SLEEP_TICKS`）。
プロセスは受信の期限を i32 の最大まで選べるが、スレッドが頼む待ちは、カーネルが差で比べられる
範囲の十分内側にとどまる。期限の 0 は「期限なし」の意味なので、0 に当たる期限は 1 にする
（1 tick 遅れる）。新しい期限を足す OS_CALL（ping、受信の期限、ARP の待ち）は、`NET` で
スレッドを起こして期限を見直させる。

### 5.5 受け取り

`receive` は 1 つの frame を、答えるか、届けるか、1 つの理由で捨てて数える。上から順に見る。

| 見ること | だめなら |
| --- | --- |
| Ethernet header（14 B）がある | `short_frames` |
| EtherType が IPv4（0x0800）か ARP（0x0806） | `unsupported` |
| 宛先 MAC が自分か、ブロードキャスト | `not_for_us` |
| 送り主 MAC が自分ではない | `not_for_us` |
| ARP：28 B ある | `short_frames` |
| ARP：Ethernet と IPv4（hrd 1、pro 0x0800、hln 6、pln 4）、op が 1 か 2 | `unsupported` |
| ARP：目当ての IP（tpa）が自分 | `not_for_us`（その前に §5.6 の merge） |
| ARP：送り主 MAC がほかの 1 枚のカード（ブロードキャスト、マルチキャスト、全部 0、自分ではない）、送り主 IP が 0.0.0.0 か 1 台のホストのアドレス | `unsupported` |
| IPv4：20 B ある | `short_frames` |
| IPv4：版 4、IHL 5（option が無い） | `unsupported` |
| IPv4：header の checksum | `bad_checksum` |
| IPv4：20 ≤ Total Length ≤ 受け取った長さ | `short_frames` |
| IPv4：断片でない（MF も offset も 0） | `unsupported` |
| IPv4：宛先が自分の IP | `not_for_us` |
| IPv4：送り主が 1 台のホストのアドレス（RFC 1122 3.2.1.3） | `unsupported` |
| IPv4：Protocol が ICMP（1）か UDP（17） | `unsupported` |
| ICMP：8 B ある、checksum、echo（type 8 か 0、code 0） | `short_frames`、`bad_checksum`、`unsupported` |
| echo 要求：送り主 MAC がほかの 1 枚のカード | `unsupported` |
| echo 返事：待っている ping に合う | `not_for_us` |
| UDP：8 ≤ Length ≤ 受け取った長さ、checksum（0 でなければ） | `short_frames`、`bad_checksum` |
| UDP：宛先の port を誰かが持つ | `no_port` |
| UDP：port の列に空きがあり、data が 512 B 以下 | `queue_full` |

1 台のホストのアドレスでないのは、0.0.0.0、自分、10.0.0.0 と 10.0.0.255、127.0.0.0/8、
224.0.0.0 以上（マルチキャストと予約。255.255.255.255 もここ）である。ほかのネットワークの
ホストは、送り主としては受け付ける。TTL は見ない。ルータでないホストは、TTL が 2 未満という
だけで捨ててはならない（RFC 1122 3.2.1.7）ので、TTL 0 の echo 要求にも答える。

echo 要求には、同じ Identifier、Sequence Number、data の echo 返事で、要求の frame の送り主の
MAC へ答える（ARP キャッシュは見ない）。返事は要求と同じ長さになる。echo 返事は、Identifier
（ping の持ち主の pid の下 16 bit）、Sequence Number、送り主の IP が合う ping に渡し、
往復時間と TTL を記録して、持ち主のプロセスに `ProcessSignal::NET` を通知する。

### 5.6 ARP

**キャッシュ**（`arp.mln` の `ArpCache`）は 8 個の対応（IP → MAC）を持つ。1 つは、それを
教えたか新しくした ARP packet から 60 s 信じる（`arp.LIFETIME_TICKS` = 60000 tick、1 tick 1 ms）。
古くなったかは使う時にだけ見る。lookup が古い対応を見つけると、その場で消して「無い」と答え、
packet は新しい問い合わせを待つ。掃除はせず、60 s は定数である。8 個が全部新しい時は、一番
古いものと入れ替える。tick は差で比べるので、tick の数が一周しても正しい。

**覚える。** 自分の IP 宛ての要求と返事からは、送り主を覚える。ただし覚えるのは送れる相手
（§5.2）だけで、ほかのネットワークのホストには答えるが覚えない。送り主 IP が 0.0.0.0 の
probe（RFC 5227）には答えるが、何も覚えない。ほかの宛ての ARP packet は、キャッシュがすでに
送り主を持っている時だけ、その MAC を新しくする（RFC 826 の merge）。新しい対応は入れない。
だから MAC を変えたことを知らせるホスト（gratuitous ARP）には、それからそちらへ送る。覚えるか
新しくするたびに、その対応の 60 s が始まり直す。RFC 1122 2.3.2.1 はホストからの ARP
ブロードキャストで始め直すことを挙げるが、このスタックは自分宛ての返事と、対応を新しくした
packet でも始め直す。

**待っている packet**（`net.unsafe.mln` の `g_waits`）。宛先の MAC がキャッシュに無ければ、
packet は 4 つの待ちの枠の 1 つに置かれ、ARP 要求がブロードキャストで出る。枠は宛先ごとに 1 つで、
同じ宛先への新しい packet は古い方と入れ替わる（古い方は失われる。RFC 1122 2.3.2.2 は、
宛先ごとに少なくとも最新の 1 つを残すべきとする）。答えが来れば、Ethernet header を書いて送る。要求は 250 tick
ごとに 3 回まで出し、3 回目から 250 tick 待っても答えが無ければ（最初から 750 tick）、packet を
捨てる。それが ping なら `Unreachable` にする。UDP のデータグラムなら黙って捨てる
（`NET_UDP_SEND` はもう `Ok` を返している）。4 つの枠が全部ほかの宛先を待っていれば、
送り手は `NoSlot` を受け取る。

### 5.7 送ること

- frame は 60 B に満たなければ 0 で埋める。
- IPv4 header は IHL 5、Type of Service 0、DF、TTL 64。Identification は送るたびに 1 つ
  増える 16 bit の数（最初は 1）。
- このスタックが始める IPv4 packet は、一番長い UDP でも 540 B（20 + 8 + 512）で、
  `ethernet.MTU` の 1500 B に収まる。echo 返事は要求を写すので、1518 B の frame に入る
  1504 B まで長くなる。
- UDP の checksum はいつも計算し、計算が 0 なら 0xFFFF を送る。受け取った UDP の checksum は
  0 でなければ確かめる。
- ping の echo 要求の data は 56 B（0 から 55）。

### 5.8 時間

時間はカーネルの tick（既定で 1 ms）で数え、どれも差で比べる。カーネルも眠り、futex、通知待ちの
期限を差で比べるので、tick の数が 2^31 を過ぎても、待ちは時間どおりに終わる。

| 期限 | 長さ |
| --- | --- |
| ARP 要求の問い直し | 250 tick ごと、3 回まで。あきらめるのは最初から 750 tick |
| ping の答え | `NET_PING` から 1000 tick で `TimedOut` |
| UDP の受信 | 頼んだ tick。その待ちで最初に `Pending` を答えた時から数える |

往復時間（`PingReply.rtt`）は、`NET_PING` から、返事がスタックに届くまでを、カーネルの時計の
単位（1 tick = 256）で測る。宛先の ARP を待った時間も入る。`ping` はそれを 1 tick = 1 ms と
して ms で出す。ゲストが忙しいと、エミュレータは 1 tick に少なくとも 200,000 命令を走らせる
ので、tick は 1 ms より長くなり、出る時間は実時間より短く、整数の ms に寄る。

### 5.9 ロック

OS_CALL のサービスは、割り込みのディスパッチャの中で割り込みを止めて走るので、どれも一度に
終わる。スレッドは切り替えられうるので、1 つの frame の処理と、タイマーの 1 回の見回りの間、
割り込みを止める。外から呼ぶ関数もどれも止める。だから半端に変わった状態が見えることは無い。

これは単純で、割り込みは遅れて届くだけである。キーとマウスの列は 64 個あり、カードの列（32）は
リング（16）より深い。止めていた間の tick は、あとから 1 つずつ数えられて追いつく。ただしタイマーは
32 tick より遅れると今に合わせ直す（`runtime/MyEmulator/src/machine/timer.rs` の `service`）ので、
それを超えた分は数えられず、カーネルの時計はそのぶん遅れたままになる。代わりに、frame を処理する間はほかの割り込み
（タイマー、マウス、キー、カード）が待つ。ping の echo 要求で約 44,000 命令、1514 B の frame で
約 50 万命令である。単純さのために残した、既知の弱いところである。

### 5.10 数えるもの

`NetCounters`（`NET_INFO` が返す）。スタックがリングから取った frame は、どれも 1 つの
`*_in` に数えられるか、1 つの理由で捨てたものとして数えられる。

| 欄 | 数えるもの |
| --- | --- |
| `rx_frames`、`tx_frames` | スタックがリングから取った frame、カードが受け取った送る frame |
| `arp_in`、`arp_out` | 受けた・送った ARP の要求と返事 |
| `icmp_in`、`icmp_out` | 受けた・送った echo の要求と返事 |
| `udp_in`、`udp_out` | port に届いた・送ったデータグラム |
| `short_frames` | header より短い。長さの欄が packet に合わない（受け取った長さより長い、自分の header より短い） |
| `bad_checksum` | IPv4、ICMP、UDP の checksum が合わない |
| `not_for_us` | ほかの MAC や IP 宛て、自分の MAC から来た、待つ ping の無い echo 返事 |
| `unsupported` | 扱わない EtherType、版、option、断片、Protocol、ICMP や ARP の種類。ほかの 1 枚のカードのものでない送り主 MAC。1 台のホストが持てない送り主のアドレス |
| `no_port` | 誰も持たない port へのデータグラム |
| `queue_full` | port の列が満杯、または 512 B を超えるデータグラム |
| `card_overruns` | カードが列のあふれを報告した回数（ドライバの `device_overruns`） |

`RX_OVERRUN` は数ではなく旗なので、1 回の報告が何枚の損失かは分からない。`card_overruns` は
少なくともこれだけ、という数である。

### 5.11 上限

| もの | 上限 | コード |
| --- | --- | --- |
| カードの受信の列 | 32 frame | `NET_RX_FIFO_DEPTH`（`constants.rs`） |
| 1 回のサービス点で取り出すデータグラム | 32 | `POLL_BUDGET`（`net.rs`） |
| 送る frame の長さ | 14〜1518 B（受け取るのは 1 B から） | `NET_MIN_FRAME`、`NET_MAX_FRAME` |
| カーネルのリング | 16 枠 × 1518 B | `SLOTS`、`MAX_FRAME`（`io/net.unsafe.mln`） |
| スレッドが 1 回に処理する frame | 4 | `FRAMES_PER_PASS` |
| ARP キャッシュ | 8 個、60 s | `ArpCache.entries`、`arp.LIFETIME_TICKS` |
| ARP を待つ packet | 4（宛先ごとに 1） | `g_waits` |
| 同時の ping | 機械全体で 8 | `g_pings` |
| UDP の port | 機械全体で 8。0 を頼むと 49152 から順に | `g_ports`、`FIRST_EPHEMERAL_PORT` |
| port の列 | 4 個 × 512 B | `QUEUE_DEPTH`、`UDP_DATA_MAX` |
| スレッドのスタック | 16 KiB | `TASK_STACK_BYTES`（`boot/main.unsafe.mln`） |

### 5.12 タイムライン

エミュレータの `--timeline` では、スレッドが処理する frame ごとに `net rx` の区間、送る frame
ごとに `net tx` の印が付く。カードが割り込みを立てた frame の前には、その割り込みの印がある。
原因が net だけなら `irq net` で、タイマーなどと重なると先の原因の名前になる（§3.4）。
リングが満杯の間カードで待った frame は、割り込みではなくスレッドの `pop` がリングに移すので、
移した割り込みの印は無い。

## 6. サービス（OS_CALL の `NET_*`）

7 つのサービスは `contracts/myos/services.contract.mln` の `LOG` のあとに足した。前の番号は
変えていない。記録は `contracts/myos/net-args.contract.mln` にあり、どれも
`impl OsCall for 記録 = OsService::…;` で 1 つのサービスに結ばれ、答えは呼んだプロセスの
メモリの `result_out` へ、OS の user-memory の関数だけで書かれる。IPv4 アドレスは書いた順の
1 語（10.0.0.2 は `0x0A000002`）、port は 1〜65535。

| サービス | 記録 | 答え |
| --- | --- | --- |
| `NET_INFO` | `NetInfoArgs { result_out }` | `Result<NetInfo, NetError>`：MAC、アドレス、prefix の長さ（24）、`NetCounters` |
| `NET_PING` | `NetPingArgs { destination, sequence, result_out }` | `Result<_, NetError>`：送ったか ARP を待っていれば `Ok` |
| `NET_PING_RESULT` | `NetPingResultArgs { sequence, result_out }` | `Result<PingReply, NetError>`：返事、または `Pending`、`TimedOut`、`Unreachable` |
| `NET_UDP_BIND` | `NetUdpBindArgs { port, result_out }` | `Result<i32, NetError>`：取った port（0 を頼むと 49152 から空いたもの） |
| `NET_UDP_SEND` | `NetUdpSendArgs { port, destination, destination_port, data, length, result_out }` | `Result<_, NetError>`：送ったか ARP を待っていれば `Ok` |
| `NET_UDP_RECV` | `NetUdpRecvArgs { port, buffer, capacity, timeout, result_out }` | `Result<UdpReceived, NetError>`：一番古いデータグラム、または `Pending`、`TimedOut` |
| `NET_UDP_CLOSE` | `NetUdpCloseArgs { port }` | 答えない（`FS_CLOSE` と同じ） |

| `NetError` | いつ |
| --- | --- |
| `NoNetwork` | ネットワークが無い（カードが無い、リンクが無い、アドレスにならない MAC、スレッドが無い） |
| `Pending` | まだ。`ProcessSignal::NET` が arm されたので、待ってからもう一度聞く |
| `TimedOut` | 期限までに答えが来なかった |
| `Unreachable` | 誰もそのアドレスに ARP で答えなかった。または送れる相手でない（ネットワークの外、.0、.255、自分） |
| `PortInUse` | その port はもう使われている（呼んだプロセス自身のものでも） |
| `NoPort` | 呼んだプロセスはその port を持っていない |
| `NoSlot` | 枠が全部使われている（port、ping、ARP を待つ packet） |
| `TooLong` | 1 つのデータグラムに入る（512 B）より長い |
| `BadArgs` | port や Sequence Number が範囲の外。そのプロセスにその番号の ping が無い |

**待ち方。** 答えが `Err(Pending)` なら、境界は呼んだスレッドの `ProcessSignal::NET`（2048）を
arm し、決まった答えなら外す。スタックは ping が決まった時、データグラムが port に着いた時、
期限が来た時に、持ち主のプロセスへ `ProcessSignal::NET` を通知する。呼び手は
`SYS_WAIT_NOTIFICATION` で待ち、起きたらもう一度聞く。サービスは割り込みを止めて走るので、
答えと arm の間に通知が来て失われることは無い。

**ping。** `NET_PING` は echo 要求を 1 つ送って（または ARP を待たせて）すぐ答える。
Identifier は呼んだプロセスの pid の下 16 bit で、同じ Sequence Number の前の ping は忘れる。
答えは `NET_PING_RESULT` で受け取り、決まった答えを返すとその ping は忘れられる。

**UDP の受信。** 受信の期限は port に 1 つで、受けるスレッドごとではない。だから 1 つの port で
受けるスレッドは 1 本にする。期限の無い受信はほかのスレッドの期限を消し、期限切れは先に
聞いたスレッドの受信を終わらせる。`timeout` が 0 以下なら期限は無い。`capacity` を超える
data は捨てる。

**境界**（`system/MyOS/src/net/syscall.unsafe.mln`）。`os_call_router` が `NET_INFO` から
`NET_UDP_CLOSE` までをここへ回す。記録は自分のサービスの番号でだけ読み、`result_out`、送る
data、受け皿の範囲を、スタックが何かする前に全部確かめる。範囲が呼んだプロセスのものでなければ
カーネルが `BadAddress` で答え、何も送らず、何も取らない。データグラムの bytes は 512 B の
カーネルのバッファを通る。

**プロセスが終わると**、`os_call_router.release_process` が `net_syscall.process_gone` を呼び、
そのプロセスの port を閉じ、ping を忘れる（ARP を待つ packet は残るが、もうその ping ではない）。

## 7. ライブラリ（MyStdLib の `hosted/net`）

`toolchain/MyStdLib/hosted/net.unsafe.mln`（namespace `net`）は、サービスを呼ぶ側だけで、
スタックではない。どの呼び出しも答えを先に `Err(NoNetwork)` にしておくので、OS が断った呼び出し
（このプロセスのメモリでない記録、サービスの無い OS）は「ネットワークが無い」と読める。

| 関数 | 何をする |
| --- | --- |
| `info()` | `NET_INFO` |
| `ping_send(ip, sequence)` | `NET_PING` |
| `ping_result(sequence)` | `NET_PING_RESULT` を `Pending` でなくなるまで繰り返し、間は `ProcessSignal::NET` を待って眠る |
| `udp_bind(port)`、`udp_send(port, ip, destination_port, data)`、`udp_close(port)` | `NET_UDP_BIND`、`NET_UDP_SEND`、`NET_UDP_CLOSE` |
| `udp_recv(port, timeout_ticks)` | `NET_UDP_RECV` を同じく繰り返す。`UdpMessage`（送り主、port、長さ、512 B の data、`text()`）を返す |
| `parse_ip(text)`、`format_ip(ip)`、`format_mac(info)` | `"10.0.0.2"` と 1 語の間の読み書き、MAC を `02:00:00:00:00:01` に |

## 8. プログラム

`system/MyOS/user/apps/` にあり、`make build` が `/bin` に入れる。Terminal の `sh` の `help` に
載っている。

**ip**

```text
$ ip
eth0: mac 02:00:00:00:00:01 inet 10.0.0.1/24
rx 9 frames, tx 12 frames, dropped 0
$ ip -s
eth0: mac 02:00:00:00:00:01 inet 10.0.0.1/24
rx 9 frames, tx 12 frames, dropped 0
arp in 1, out 4; icmp in 6, out 6; udp in 2, out 2
dropped: 0 short, 0 bad checksum, 0 not for us, 0 unsupported, 0 no port, 0 queue full, 0 card overruns
```

`dropped` は、ほかのホスト宛て（`not for us`）を除いた、捨てた数の合計である。ほかのホスト宛ては
線のふつうの行き来だからで、`ip -s` にだけ出る。`card_overruns` を含むので、少なくともこれだけ、
という数になる。ネットワークが無ければ `eth0: down (no network)`。ほかの引数は
`usage: ip [-s]`（終了コード 1）。

**ping**

```text
$ ping -c 1 10.0.0.2
PING 10.0.0.2: 56 data bytes
64 bytes from 10.0.0.2: icmp_seq=1 ttl=64 time=3.00 ms
--- 10.0.0.2 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss
```

`ping <address> [-c count]`。回数は既定で 4、`-c` で 1〜65535（アドレスの前でも後でもよい）。
要求は 1 秒おきに出す。次の要求まで、1000 tick から返事の往復を引いただけ眠り（誰も起こさない
語の futex を時間切れまで待つ）、時間切れのあとと最後の要求のあとは眠らない。返事が来なければ
`Request timeout for icmp_seq=2`、誰も ARP に答えなければ統計の前に `ping: 10.0.0.9: unreachable`。
送れる相手でなければ（ネットワークの外、自分、.0、.255）、`PING` の行のあとに
`ping: 10.1.0.1: unreachable` を出して終わる（何も送っていないので統計は出ない）。ほかに `ping: no network`、`ping: 10.0.0.300: bad address`、
`usage: ping <address> [-c count]`。返事が 1 つでも来れば終了コード 0、来なければ 1。

**udp**

```text
B$ udp listen 7 -n 1
udp: listening on port 7
udp: 5 bytes from 10.0.0.1:49152: hello
A$ udp send 10.0.0.2 7 hello
udp: reply from 10.0.0.2:7: hello
```

`udp listen <port> [-n count]` は port に着くデータグラムをそれぞれ出し、来たところへ送り返す。
ただし送り主の port が 0（「答える先が無い」、RFC 768）なら送り返さない。`-n` があればその数で
終わる。`udp send <address> <port> <text>` は 49152 からの空いた port から行の残り（空白も
そのまま）を送り、2000 tick まで返事を待つ。来なければ `udp: no reply`（終了コード 1）。
エラーは `udp: ` に `NetError` の説明を付けて出す（`udp: port in use`、`udp: unreachable`、
`udp: no network` など）。

## 9. 2 台で動かす、確かめる

**`make run-net`** は system を build し、`qa/runners/run_net_pair.py` で 2 台を走らせる。
A は MAC 02:00:00:00:00:01（10.0.0.1）で 127.0.0.1:9001 から :9002 へ、B はその逆。窓の題は
`MyComputer A 10.0.0.1` と `MyComputer B 10.0.0.2`。それぞれ `build/disk.img` の新しい写し
（`build/net/a.img`、`b.img`）で起動し、記録を `build/net/a.pcap`、`b.pcap` に、出力を
`[A]`、`[B]` を付けて画面と `build/net/a.log`、`b.log` に書く。タイマーは 1 ms の tick
（`--timer-interval 1000`）。一度に走るのは 1 組だけで（`build/net/run-net.lock`）、2 組目は
最初の組の disk に触る前に止まる。1 台が起動できなければ（ポートがふさがっている、など）
もう 1 台も止め、Ctrl+C で両方が報告を出して終わる。`ARGS="--headless --seconds N"` で窓なし、
N 秒で終わる。

**`make net-test`** は system を build し、`system/MyOS/tests/net_e2e_test.py` を走らせる。

1. 2 台：両方で `ip`、両方向に `ping -c 3`、答えの無いアドレスへの `ping`、両方向の UDP。両方の
   記録が同じ frame を byte ごとに持ち、`ip -s` の数とカードの報告が合うこと。
2. このスクリプトが A の相手になる：Linux のホストの ARP 要求、echo 要求、データグラムに byte
   ごとに同じ返事、壊れた frame には何も答えない、ほかのアドレスへ移った MAC、Ctrl+C で port
   が返ること、200 個の echo 要求の一気の送り、速く送り続けられても時計が進み `ip` が終わり
   `ping` が `unreachable` を言うこと、どの frame も 1 度だけ数えられること。
3. ネットワークの無い 1 台：`ip`、`ping`、`udp` がそう言うこと。

`make net-test ARGS="--part peer"` で一部だけ（`pair`、`peer`、`nonet`）走り、`ARGS=-v` で
Terminal も出る。各回の disk は
`build/tmp/net-e2e` の下の自分のフォルダに置き、Terminal の文字、ログ、記録を `qa/outputs/net-e2e`
に残す。`make qa` には入らない（ほかの UI の end-to-end と同じ）。

単体のテスト：エミュレータの `cargo test`（`src/machine/net.rs` のテストと、2 つの `myemu`
が `--control-stdio` で frame を交わす `tests/net_two_machines.rs`）。`make qa` の `net` の組は、
偽のカードを相手にするドライバのテスト（`system/MyKernel/tests/io/net_device.unsafe.test.mln`）
と、プロトコルとサービスのテスト（`system/MyOS/tests/net/*.test.mln`。Linux が作った frame を
bytes で持つ）を走らせる。

## 10. 弱いところと、RFC から外れるところ

知っていて残したもの：

- **1 つの frame を処理する間、割り込みを止める**（§5.9）。ほかの割り込みは
  echo 要求 1 つで約 44,000 命令、1514 B の frame で約 50 万命令待つ。時計が 32 tick
  より遅れると、その分の tick は数えられない。
- **UDP の受信の期限は port に 1 つ**（§6）。1 つの port で受けるスレッドは 1 本にする。
- **既定の MAC**（§3.6）。MyOS の 2 台には、最後のバイトが違い、`00` でも `ff` でもない MAC が
  要る。`make run-net` とテストは `--net-mac` を渡す。
- **カードのあふれは回数でしか分からない**。`card_overruns` と `ip` の `dropped` は下限である。
- **否定のキャッシュが無い**。答えないホストへの ping は、毎回 750 tick の ARP を待つ。
- **プロセスごとの上限が無い**。1 つのプロセスが ping の 8 つや port の 8 つを全部持てる。まだ
  MAC の分からない同じアドレスへの 2 つの ping は待ちの枠を分け合い、古い方の要求は失われて
  時間切れになる。
- **往復時間は tick で測る**（§5.8）。ゲストが忙しいと実時間より短く出る。

RFC 1122 から外れるところ：

- ARP 要求は 250 tick ごと、つまり 1 秒に 4 回出る。2.3.2.1 が勧めるのは、1 つの宛先に 1 秒 1 回
  まで。
- ARP キャッシュの 60 s は定数で、変えられない（2.3.2.1 は時間切れを使うなら変えられるように
  すべきとする）。古さは使う時にだけ見る。
- TTL は 64 に決まっていて、変えられない（3.2.1.7 は決まった値を設定できることを求める）。
- IP option のある packet と断片は捨てる（3.2.1.8 は知らない option を無視して受け取ること、
  3.3.2 は組み立てを求める）。
- IPv4 のブロードキャストとマルチキャストの宛先は受け取らない（`not_for_us`）。
- ICMP のエラーは送らない。閉じた port へのデータグラムは黙って捨てる（4.1.3.1 は Port
  Unreachable を送るべきとする）。
