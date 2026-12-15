# MyNetで学ぶネットワーク：アプリから仮想ケーブルまで

この文書は、MyComputer の 2 台の機械のあいだで frame がどう流れるかを、層ごとに追う学習ガイド
である。実装の規則（レジスタ、上限、エラー、サービス）は
[MyNet：2 台をつなぐ仮想 NIC と IPv4 スタック](../design/mynet-virtual-nic.md) にある。

ping 1 回を、実際の記録（線を通る frame の bytes、それぞれの機械で走った命令の数、時間）で
細かく追うのは、コースの第 13 章「ネットワーク」（`docs/atlas/pages/learn-network/`、文書マップと
一緒に公開）である。文書マップには同じ道のりが流れ「ping を 1 回」として描いてある。この文書は
その前に読む地図にあたる。

自分で動かすには `make run-net` を使う。窓が 2 つ開き、A が 10.0.0.1、B が 10.0.0.2 になる。
A の Terminal で `ping 10.0.0.2` や `ip -s` を打てる。

## 1. 最初に全体像を見る

ネットワーク通信は、アプリが直接 NIC を操作する仕組みではない。送るデータは層を下り、
受ける側では逆に上る。MyComputer では次のようになる。

```text
MyComputer A (10.0.0.1)                           MyComputer B (10.0.0.2)

ping                     user/apps/ping.mln        (the network thread answers)
  | net.ping_send        MyStdLib hosted/net                  ^
  v OS_CALL NET_PING                                          |
net.ping: ICMP, IPv4     MyOS src/net              net: answer_echo
  | Ethernet frame                                            ^
  v                                                           |
net_device.send          MyKernel src/io/net       net_device ring <- drain_hw
  | NET_ADDR, NET_LEN, NET_CMD = 1                            ^ IRQ bit 10
  v                                                           |
MyNet card A ======== one host UDP datagram ========> MyNet card B
```

それぞれの層は、すぐ下の層に渡すデータを作る。

| 層 | 主な役割 | 識別に使うもの | MyComputer のどこ |
| --- | --- | --- | --- |
| アプリ | ping など利用者向けの動作 | アプリ固有 | `system/MyOS/user/apps/` の `ip`、`ping`、`udp` |
| ICMP / UDP | echo、アプリ間のデータ配送 | ICMP の type、UDP の port | `system/MyOS/src/net/icmp.mln`、`udp.mln` |
| IPv4 | IP アドレスのあいだの配送 | IP アドレス | `ipv4.mln`、`net.unsafe.mln` |
| Ethernet | 同じ線の上の NIC のあいだの配送 | MAC アドレス | `ethernet.mln`、`arp.mln` |
| ドライバ | frame とカードの受け渡し | MMIO レジスタ | `system/MyKernel/src/io/net.unsafe.mln` |
| UDP tunnel | エミュレータのあいだで frame を運ぶ | ホストの IP と UDP port | `runtime/MyEmulator/src/machine/net.rs` |

## 2. ping 1 回で線を通る 4 つの frame

2 台が起動したばかりで、A の ARP キャッシュが空の時、A で ping を打つと、1 回目の echo で
線を通る frame は 4 つである。`make net-test` が A で最初に打つ `ping -c 3 10.0.0.2` の記録の
はじめの 4 つ（`tcpdump -nn -e -r`、時刻を省いた）:

```text
02:00:00:00:00:01 > ff:ff:ff:ff:ff:ff, ethertype ARP (0x0806), length 60: Request who-has 10.0.0.2 tell 10.0.0.1, length 46
02:00:00:00:00:02 > 02:00:00:00:00:01, ethertype ARP (0x0806), length 60: Reply 10.0.0.2 is-at 02:00:00:00:00:02, length 46
02:00:00:00:00:01 > 02:00:00:00:00:02, ethertype IPv4 (0x0800), length 98: 10.0.0.1 > 10.0.0.2: ICMP echo request, id 36, seq 1, length 64
02:00:00:00:00:02 > 02:00:00:00:00:01, ethertype IPv4 (0x0800), length 98: 10.0.0.2 > 10.0.0.1: ICMP echo reply, id 36, seq 1, length 64
```

1. A の `ping` は `net.ping_send` で `OS_CALL(NET_PING)` を呼ぶ。MyOS の `net.ping` は echo 要求を
   組むが、10.0.0.2 の MAC を知らない。要求を待ちの枠に置き、ARP 要求をブロードキャストする。
   `ping` は `NET_PING_RESULT` で答えを聞き、`Pending` を受けて眠る。
2. B のカードは frame を列に入れて割り込みの原因 bit 10 を立てる。カーネルの `drain_hw` が
   frame をリングに移し、割り込みのディスパッチャが B のネットワークのスレッドを起こす。スレッドは
   ARP 要求が自分宛てと見て返事を送る。
3. A のネットワークのスレッドは返事で 10.0.0.2 の MAC を覚え、待たせていた echo 要求を送る。
4. B のスレッドは echo 要求に、同じ Identifier（36 は A の `ping` の pid）、Sequence Number、
   data の echo 返事で答える。
5. A のスレッドは返事を `ping` の要求に合わせ、`ProcessSignal::NET` で `ping` を起こす。`ping` は
   もう一度 `NET_PING_RESULT` を聞いて `64 bytes from 10.0.0.2: icmp_seq=1 ttl=64 time=3.00 ms`
   を出す。

2 回目の ping は ARP 無しで出る。A は 10.0.0.2 の MAC を 60 s 覚えているからである。

## 3. 「内側の UDP」と「外側の UDP」

MyNet の UDP tunnel と、MyOS が話す UDP（`udp` コマンド）は別物である。

```text
Host UDP datagram (MyEmulator makes it)
+---------------------------------------------------------+
| Host IP | Host UDP | Ethernet frame                    |
|                   +-------------------------------------+
|                   | Ethernet | Guest IPv4 | Guest UDP  |
|                   |          |            | app data   |
+---------------------------------------------------------+
```

- **外側の UDP** は、Rust で書いた MyEmulator がホスト OS の socket で送る。
- **内側の UDP** は、MyOS 自身が packet の bytes を組み立てて送る。
- 外側は仮想の LAN ケーブルの作り方で、MyComputer からは見えない。
- 内側は MyComputer のネットワークスタックで、学ぶ対象である。

ping は UDP ではなく ICMP を使うので、内側は次の形になる。

```text
Host UDP datagram
└── Ethernet frame
    └── IPv4 packet
        └── ICMP Echo message
```

## 4. カプセル化：ヘッダを前に付けていく

アプリのデータは、下の層へ渡るたびに header が付く。これをカプセル化という。
`udp send 10.0.0.2 7 hello` の 5 B なら、次のようになる。

```text
Application                                                 5 B
                                               +-----------+
                                               | h e l l o |
                                               +-----------+
UDP                                  +---------+-----------+ 13 B
                                     | UDP 8 B | hello     |
                                     +---------+-----------+
IPv4                       +---------+---------+-----------+ 33 B
                           | IP 20 B | UDP 8 B | hello     |
                           +---------+---------+-----------+
Ethernet         +---------+---------+---------+-----------+-----------+ 60 B
                 | Eth 14B | IP 20 B | UDP 8 B | hello     | zeros 13 B|
                 +---------+---------+---------+-----------+-----------+
```

Ethernet の frame は 60 B（FCS を除く）に満たなければ 0 で埋める。受ける側では逆に、
Ethernet header を確かめて外し、IPv4 header を確かめて外し、UDP の宛先 port へ data を渡す。
確かめに失敗した packet は上へ渡さずに捨て、理由ごとに数える（`ip -s` で見える）。

## 5. ヘッダの中身

それぞれの header のバイトの並びは、プロトコルのファイルの先頭のコメントに表がある
（`system/MyOS/src/net/ethernet.mln`、`arp.mln`、`ipv4.mln`、`icmp.mln`、`udp.mln`）。数は
network byte order（big-endian）で並び、16 bit の `0x1234` はメモリでは `12 34`、アドレスの
10.0.0.2 は `0a 00 00 02` になる。実際の frame を 1 バイトずつ読むのは第 13 章である。

| header | 長さ | 中身 | MyOS が受け取る時に確かめること |
| --- | --- | --- | --- |
| Ethernet | 14 B | 宛先 MAC、送り主 MAC、EtherType（`0x0800` IPv4、`0x0806` ARP）。preamble と FCS は無い | 14 B ある。EtherType が IPv4 か ARP。宛先 MAC が自分かブロードキャスト（`ff:ff:ff:ff:ff:ff`）。送り主 MAC が自分でない |
| ARP | 28 B | hardware と protocol の種類（Ethernet 1、IPv4 `0x0800`、長さ 6 と 4）、操作（1 = 要求、2 = 返事）、送り主と目当ての MAC と IP | 28 B ある。Ethernet と IPv4 のもの。送り主の MAC がほかの 1 枚のカードのもの。送り主の IP が 0.0.0.0 か、1 台のホストが持てるもの |
| IPv4 | 20 B | 版と header の長さ（`0x45`）、Total Length、Identification、Flags と Fragment Offset、TTL、Protocol（1 ICMP、17 UDP）、Header Checksum、送り主と宛先のアドレス | 20 B ある。版 4 で option が無い（IHL 5）。checksum が合う。Total Length が受け取った長さに収まる。断片でない。宛先が自分（ブロードキャストも受けない）。送り主が 1 台のホストのアドレス（RFC 1122 3.2.1.3） |
| ICMP echo | 8 B + data | Type（8 = 要求、0 = 返事）、Code 0、Checksum、Identifier、Sequence Number | 8 B ある。checksum が合う。echo である |
| UDP | 8 B + data | 送り主と宛先の port、Length、Checksum（擬似 header も足す。0 は「計算していない」） | 8 ≤ Length ≤ 受け取った長さ。checksum が 0 でなければ合う。宛先の port を誰かが持つ |

1 台のホストが持てないアドレスは、0.0.0.0、自分、10.0.0.0、10.0.0.255、127.0.0.0/8、224.0.0.0 以上
である。TTL は見ない。ルータでないホストは、TTL が 2 未満というだけで捨ててはならない（RFC 1122
3.2.1.7）。MyOS が送る IPv4 packet は DF を立て、TTL を 64 にする。

**ARP。** IPv4 で送りたくても、Ethernet header には宛先の MAC が要る。ARP は「この IP アドレスを
持つ NIC の MAC アドレスを教えて」と、同じ線の上にブロードキャストで聞く protocol である
（RFC 826）。`A: Who has 10.0.0.2? Tell 10.0.0.1` に `B: 10.0.0.2 is at 02:00:00:00:00:02` と答える。

- A は返事を ARP キャッシュ（8 個）に入れ、それから 60 s のあいだ B の MAC を宛先に使う。
  60 s を過ぎた対応は、次に使う時に捨てて、聞き直す。
- 答えを待つあいだ、送りたい packet は待ちの枠（宛先ごとに 1 つ、全部で 4 つ）に置かれる。
  要求は 250 tick ごとに 3 回まで出し、それでも答えが無ければ packet を捨てる。`ping` なら
  `ping: 10.0.0.9: unreachable` になる。
- B も、自分宛ての要求から A を覚える。ほかの宛ての ARP でも、キャッシュにある送り主の MAC は
  新しくする（RFC 826 の merge）。

**ICMP echo。** 受けた側は要求の Identifier、Sequence Number、data をそのまま使い、Type を返事に
して checksum を計算し直し、要求が来た MAC へ返す。MyOS は `ping` の要求の Identifier に頼んだ
プロセスの pid の下 16 bit を、data に 56 B（0 から 55）を入れる。message は 64 B、IPv4 packet は
84 B、frame は 98 B になる。

**UDP。** Ethernet は MAC、IPv4 は IP、UDP は port を見て届け先を決める。同じ機械の上でも、
port 7 で `udp listen 7` しているプロセスと、49152 の port から返事を待つ `udp send` は別の受け取り
手になる。MyOS の port は全部で 8 つで、port ごとに 4 個（各 512 B まで）を貯める。

## 6. MMIO は CPU とデバイスの会話

MyComputer では、NIC の関数を直接呼ぶのではなく、決められたアドレスへ値を読み書きする。これが
memory-mapped I/O（MMIO）である。MyNet のレジスタは 4 つしか無い。

```text
CPU instruction                    what MyNet does

write NET_ADDR,   <frame address>  the frame is here in RAM (physical)
write NET_LEN,    60               it is 60 bytes long
write NET_CMD,    1                send it (TX): done before the write returns
read  NET_STATUS                   bit 3 ERROR set? then the send failed
```

ふつうの RAM と違い、MMIO への書き込みはデバイスを動かす。`NET_CMD` に 1 を書くのは数を
しまうことではなく、RAM の範囲を確かめ、frame を写し、ホストの UDP で送れ、という命令である。
受け取りも同じレジスタを使い、`NET_CMD` に 2 を書く。`NET_LEN` は読むと、受信の列の先頭の
frame の長さを返す。

## 7. 送るとき

```text
MyOS (net)          net_device.send        MyNet card              Host UDP
 |                     |                      |                       |
 | build the frame     |                      |                       |
 |-------------------->| interrupts held      |                       |
 |                     | NET_ADDR, NET_LEN    |                       |
 |                     |--------------------->|                       |
 |                     | NET_CMD = 1          |                       |
 |                     |--------------------->| check the RAM range   |
 |                     |                      | send_to(peer) ------->|
 |                     | read NET_STATUS      |                       |
 |                     |<---------------------| (done in the write)   |
```

カードはコマンドの書き込みの中で RAM から写して送り終える。だから `send` が戻れば、MyOS は
バッファをすぐまた使える。送っても割り込みは来ない。`ERROR` はどのコマンドにも共通なので、
ドライバは割り込みを止めてからレジスタを書き、受け取りの手順と混ざらないようにする。

## 8. 受け取るとき

```text
Host UDP     MyNet card (FIFO 32)      IRQ         drain_hw (kernel)     net thread (MyOS)
   |                |                   |                 |                     |
   | datagram       |                   |                 |                     |
   |--------------->| into the FIFO     |                 |                     |
   |                | cause bit 10 ---->| dispatch        |                     |
   |                |                   |---------------->|                     |
   |                |<---------------------- NET_CMD = 2  | into a ring slot    |
   |                |                   |                 | KernelSignal::NET ->|
   |                |                   |                 |                     | parse, answer, pop
```

割り込みのハンドラがするのは、カードの列からカーネルのリング（16 枠）へ移すところまでである。
Ethernet や IPv4 を読むのは、MyOS のネットワークのスレッドで、1 回に 4 つまで処理しては
タイマー（ARP の問い直し、ping の期限）を見る。

リングが満杯なら、`drain_hw` は frame をカードに残して戻る。カードの列も満杯になると、カードは
新しい frame を捨てて `RX_OVERRUN` を立て、割り込みは立てない。これを背圧という。満杯でも読み
続けて捨てていると、速く送り続ける相手が CPU を割り込みの中に閉じ込めてしまう。スレッドが
`pop` で枠を返すと、カードに残っていた次の frame がそこへ入る。

ただしスレッドは、1 つの frame を処理する間は割り込みを止めている（状態をほかと分け合うため）。
echo 要求 1 つで約 44,000 命令、1514 B の frame で約 50 万命令、ほかの割り込みは待つ。割り込みも
キーやマウスの列も失われないが、待たされる。時計が 32 tick より遅れると、その分の tick は数えられない。
設計書が残した弱いところの 1 つである。

## 9. バッファの持ち主

送り受けの途中で、誰がその bytes を書き換えてよいかがはっきりしないと、処理中の frame が壊れる。

```text
TX:
MyOS buffer --copied during NET_CMD=1--> host socket
     ^ free again once send() returns

RX:
host socket --> card FIFO --NET_CMD=2--> kernel ring slot --> net thread reads it in place
                  ^ popped only on success      ^ written only by drain_hw, never the slot being read
                                                  the thread pops it after the reply went out
```

受け取りの RAM が悪い時にカードが frame を列から外さないのは、frame を失わずにやり直せるように
するためである。リングの先頭の枠はスレッドが `pop` するまで変わらないので、スレッドは frame を
写さずにその場で読み、返事を送り終えてから枠を返す。

## 10. なぜ最初からインターネットへつながないのか

一般の Internet へつなぐには、MyOS のネットワークスタックのほかに、ホスト側で次が要る。

```text
MyComputer
  -> virtual NIC
  -> TAP or user-mode NAT
  -> host routing / firewall
  -> LAN router
  -> Internet
```

この道を最初から使うと、packet が届かない原因が MyOS、エミュレータ、ホストの routing、権限、
firewall のどれなのか分かりにくい。UDP tunnel で 2 台を直接つなげば、Ethernet、ARP、IPv4 を
閉じた環境で確かめられる。MyOS にはルータも DHCP も無く、自分から送るのは 10.0.0.0/24 の中
だけである。

## 11. 観察する

| 見たいもの | 見方 |
| --- | --- |
| スタックが数えたもの | `ip -s`：プロトコルごとの数と、捨てた理由ごとの数 |
| 線を通った frame | `make run-net` の記録 `build/net/a.pcap` を `tcpdump -nn -e -r build/net/a.pcap` で読む |
| カードが数えたもの | エミュレータが終わる時に出す `=== MyNet (...) ===` の報告 |
| いつ何が走ったか | エミュレータの `--timeline`：`irq net`、frame ごとの `net rx`、送るごとの `net tx` |
| 全部まとめて | `make net-test`：2 台の ping と UDP、壊れた frame、一気の送りと送り続け |

## 12. 用語集

| 用語 | このプロジェクトでの意味 |
| --- | --- |
| NIC | Network Interface Controller。MyNet が仮想的に再現するデバイス |
| MMIO | メモリアドレスの読み書きでデバイスを操作する方式 |
| Frame | Ethernet の層の送り受けの単位 |
| Packet | 主に IPv4 の層の送り受けの単位 |
| Datagram | UDP の送り受けの単位。文脈により、ホストの tunnel か MyOS の UDP を指す |
| MAC address | 同じ Ethernet の線の上で NIC を見分ける 48 bit のアドレス |
| IP address | IPv4 のネットワークで相手を見分ける 32 bit のアドレス。MyOS は 10.0.0.N（N は MAC の最後のバイト） |
| Port | UDP や TCP で、同じホストの中の相手を見分ける 16 bit の番号 |
| ARP | IPv4 アドレスから、同じ線の上の MAC アドレスを問い合わせる protocol |
| ARP キャッシュ | 問い合わせた答えを覚えておく表。MyOS は 8 個を 60 s ずつ |
| IRQ | デバイスが CPU へ出来事を知らせる割り込み。MyNet は原因の bit 10 |
| FIFO | 先に入ったものから出す列。カードの受信の列は 32 個 |
| リング | 決まった数の枠を回して使う列。カーネルの受信のリングは 16 枠 |
| 背圧 | 受け手が満杯の時に送り手を待たせること。MyNet ではリングが満杯なら frame をカードに残す |
| Drop | frame や packet を上へ渡さずに捨てること |
| Checksum | header やデータの壊れを見つけるための計算値（RFC 1071） |
