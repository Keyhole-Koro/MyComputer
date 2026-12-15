# アプリ（/apps の .mbin）

## app.tasks  Tasks.tick
関数・system/MyOS/src/apps/tasks.dom.mln の tick
中の紙：app.tasks
型：@timer(1000)
型：void (borrow Tasks t) tick()
引数 t：タスクマネージャの状態（読み書きする）

1 秒ごとの TIMER イベントで [[lib.next]] から呼ばれる。[[lib.process-stats]] で読み、前回との差の比を % にして、状態とグラフの値を変える。変えた値は [[app.tasks-view]] の属性が読む。

## app.tasks-view  Tasks.view
関数・system/MyOS/src/apps/tasks.dom.mln の view
返す：画面の宣言（Window・Label・Graph など）

画面を .dom.mln に宣言する。属性に書いた値（{t.chosen} など）は束ねられ、イベントのたびに、変わった属性だけを [[lib.send-text]] などが送る。アプリは MyOS を知らない（[[policy.sdk-no-myos]]）。

## app.editor-edited  Editor.edited
関数・system/MyOS/src/apps/editor.dom.mln の edited
型：void (borrow Editor e) edited()
引数 e：エディタの状態（読み書きする）

TextArea の onEdit に書いたハンドラ。文字が変わると、CHANGE のイベントで [[lib.next]] から呼ばれる。文字そのものは受け取らない（[[os.dom]] が持っている）。初めて変わった時だけ dirty にして retitle し、タイトルの先頭に * を付ける。ハンドラが戻ると、変わった属性だけが送られる。タイトルは Window の title のフックが [[lib.send-text]] で送る。

## mem.user-request  アプリのメモリの Request
置き場・system/MyAppFramework/src/runtime/runtime.unsafe.mln の send

アプリが詰めた [[schema.request]]。OS_CALL で渡るのはこのアドレスだけで、中身は [[gateway.read]] が読みに来る。

## mem.user-strings  アプリのメモリの文字列
置き場

s0・s1 が指す文字。NUL で終わらず、長さは s0_len・s1_len で渡る。[[gateway.copy]] が OS 側に写す。

## app.tasks-share  share
関数・system/MyOS/src/apps/tasks.dom.mln の share
引数 part：その間に使った時間
引数 span：その間の全部の時間
返す：0〜100 の %

1 秒は 256,000 単位。part × 100 が i32 に収まるよう、両方を半分ずつにしてから割る。

## app.tasks-last  t.last
置き場・system/MyOS/src/apps/tasks.dom.mln の tick
フィールド last（ProcStats）：前回の読み

次の tick で差を取るために、今回の読みを覚えておく。

## app.tasks-series  グラフの系列
置き場・system/MyOS/src/apps/tasks.dom.mln の record

CPU 全体、OS、選んだ行の割合。1 秒に 1 つずつ、1 分ぶんを持つ。

## app.tasks-show  t.show
関数・system/MyOS/src/apps/tasks.dom.mln の show

系列と表を、[[app.tasks-view]] の属性が読む値に移す。値が変わった属性だけが送られる（[[lib.send-text]]）。

## app.ping  ping
関数・system/MyOS/user/apps/ping.mln の main
返す：返事が 1 つでも来れば 0、来なければ 1

/bin の ping <address> [-c count]。[[lib.net-info]] でネットワークを確かめてから、echo 要求を 1 秒おきに送り（既定は 4 回、-c で 1〜65535）、返事ごとに 1 行出す。要求は [[lib.net-ping-send]] で頼み、答えは [[lib.net-ping-result]] で眠って待つ。
出すもの：「PING 10.0.0.2: 56 data bytes」「64 bytes from 10.0.0.2: icmp_seq=1 ttl=64 time=3.00 ms」、返事が無ければ「Request timeout for icmp_seq=2」、誰も ARP に答えなければ「ping: 10.0.0.9: unreachable」、最後に統計の 2 行。ネットワークが無ければ「ping: no network」。
time は往復時間を 1 tick = 1 ms として ms にしたもの（エミュレータの --timer-interval 1000）。次の要求までは、誰も起こさない語の futex を時間切れまで待って眠る。

## app.ip  ip
関数・system/MyOS/user/apps/ip.mln の main
返す：0。-s 以外の引数なら 1

/bin の ip。[[lib.net-info]] で聞いて、「eth0: mac 02:00:00:00:00:01 inet 10.0.0.1/24」と「rx 9 frames, tx 12 frames, dropped 0」を出す。ip -s はプロトコルごとの数と、捨てた理由ごとの数（[[schema.net-counters]]）を足す。
dropped は、ほかのホスト宛て（not for us）を除いた合計。カードのあふれは報告の回数なので、少なくともこれだけ、という数になる。ネットワークが無ければ「eth0: down (no network)」。

## app.udp  udp
関数・system/MyOS/user/apps/udp.mln の main
返す：できれば 0。返事が無い、使い方が違うなどは 1

/bin の udp。udp listen <port> [-n count] は port に着くデータグラムを「udp: 5 bytes from 10.0.0.1:49152: hello」と出して送り返す（送り主の port が 0 なら返さない）。udp send <address> <port> <text> は 49152 からの空いた port から行の残りを送り、2000 tick まで返事を待つ：「udp: reply from 10.0.0.2:7: hello」、来なければ「udp: no reply」。
受けるのは [[lib.net-udp-recv]]。
