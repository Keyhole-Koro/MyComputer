# エミュレータ（MyEmulator）

## emulator.timer.clock  タイマーの時計
レジスタ・runtime/MyEmulator/src/machine/timer.rs の clock
レジスタ：0x24000088
フィールド tick 数（31–8）：それまでの tick。止めていた間の分も数える
フィールド 進み（7–0）：今の tick の中でどこまで進んだか（256 分の何）

1 tick を 256 に刻んだ時計。時刻を書くと、その時刻の後の最初の tick まで割り込みを止める（[[kernel.idle-hold]]）。0 を書けば毎 tick。

![[fig.clock-word]]

## fig.clock-word  時計の 1 語の中身
図・runtime/MyEmulator/src/machine/timer.rs の clock
図：figures/fig.clock-word.svg

上位 24 ビットが tick 数、下位 8 ビットが今の tick の進み。tick は 2^24 で一周する（既定の 1 ms tick で約 4.6 時間）ので、[[kernel.cpu-time]] は前回からの差で数える。

## emulator.keyboard  キーボード
レジスタ・runtime/MyEmulator/src/machine/keyboard.rs の KeyboardDevice
レジスタ：0x240000A0

キーの出来事を 64 個までためる列。出来事は種類（DOWN・UP・CHAR）、キーか文字のコード、修飾キーの 3 語で、先頭を STATUS・TYPE・CODE・MODS（+0xA0〜+0xAC）で読み、POP（+0xB0）に 1 を書くと捨てる。列に入ると KEYBOARD の割り込みを立てる。ホストのウィンドウのキーのほか、自動操作の input.key.type が文字ごとに CHAR を 1 つ入れる。

## emulator.net  MyNet カード
レジスタ・runtime/MyEmulator/src/machine/net.rs の NetDevice
レジスタ：0x24000130

2 台の機械をつなぐ、点と点の Ethernet のカード。レジスタはわざと 4 つにした。どのコマンドも NET_CMD への書き込みの中で終わるので、忙しい状態が無く、送りと受け取りが NET_ADDR と NET_LEN を共有できる。MAC アドレスも、レジスタ 2 つで読ませる代わりに、コマンドで RAM に書かせる。
NET_CMD（+0x130）：1 = 送る、2 = 受信の列の先頭を写して外す、3 = MAC を写す。ほかの値は ERROR。NET_STATUS（+0x134）：bit 0 リンク、1 受信あり、2 列のあふれ、3 エラー。2 と 3 は 1 を書くまで残る。NET_ADDR（+0x138）：RAM の物理アドレス（MMU を通らない）。NET_LEN（+0x13C）：書くと送る長さか受け皿の大きさ、読むと列の先頭の frame の長さ。
受け取った frame は 32 個までの列に入り、入るたびに割り込みの原因 bit 10（[[kernel.irq-net]]）を立てる。列が満杯なら新しい frame を捨てて RX_OVERRUN を立て、割り込みは立てない。frame は 1 つの UDP データグラムで相手のカードへ行く（[[emulator.net-link]]）。
--net-udp-bind と --net-udp-peer が無ければリンクは切れていて、送っても受け取っても ERROR になり、MAC は 00:00:00:00:00:00 と読める。

## emulator.net-link  UDP の線
置き場・runtime/MyEmulator/src/machine/net.rs の Link

2 台のカードをつなぐ線は、ホストの UDP ソケット 1 つ。frame（宛先 MAC から payload の終わりまで。preamble と FCS は無い）を、そのまま 1 つのデータグラムにして相手（--net-udp-peer）へ送る。管理者の権限もブリッジも要らない。
受け取るのは相手のアドレスから来たものだけ。0 B のものと 1518 B を超えるものは捨てて数える。ソケットは nonblocking で、スレッドを持たない。CPU が 1000 命令走るごとと、WFI で眠る間に起きるたびに、32 個まで取り出す。眠る間はソケットでも待つ（poll(2)）ので、frame が来れば 1 ms 以内に起きる。
--net-pcap を付けると、送った frame と列に入れた frame を pcap に書く（tcpdump -r で読める）。終わる時、送り受けした数、捨てた数、断ったコマンドの数を出す。
