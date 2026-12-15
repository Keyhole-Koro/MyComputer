# OS サービス（MyOS）

## os.router  os_call_router.handle
関数・system/MyOS/src/syscall/router.unsafe.mln の handle
型：Result<i32, OsServiceError> handle(
型：    Pid pid, i32 service, UserAddress args)
引数 pid：呼んだプロセス（カーネルが付ける）
引数 service：OsService の 1 つ
引数 args：ユーザメモリの引数

MyOS がカーネルに登録した、OS_CALL の受け口。service で振り分ける。REQUEST・REPLY・POLL は [[os.gateway]]、PROC_* はプロセスの処理（[[os.proc-stats]] など）、FS_* はファイルの処理、NET_* はネットワーク（[[os.net-syscall]]）へ。

## os.gateway  request_gateway.request
関数・system/MyOS/src/ipc/gateway.unsafe.mln の request
中の紙：os.gateway
引数 pid：呼んだプロセス
引数 user_request：ユーザメモリの要求
返す：列に入ったら true。列が満杯のときと、前の要求の返事をまだ受け取っていないときは false（アプリがやり直す）

owner を呼んだプロセスの pid で上書きし、文字列と出力先をプロセスごとの buffer にコピーしてから [[os.request-ring]] に並べる。service task が見るのは、OS 側にコピーした値だけ。返事は reply が、イベントは poll が、同じようにコピーして返す。

## os.request-ring  要求の列
置き場・system/MyOS/src/ipc/channel.unsafe.mln の g_requests
形：[[kernel.channel]]

全部のアプリの要求が並ぶ 1 本の列（IPC の channel）。1 通は 24 語。[[os.submit]] が入れ、[[os.serve]] が取り出す。

## os.serve  request_channel.serve
関数・system/MyOS/src/ipc/channel.unsafe.mln の serve
返す：1 つ以上答えたら true

[[ctx.service]] の中で、列から要求を取り出し、domain で [[os.ui-protocol]] か shell に振り分ける。結果を返事の channel に入れ、owner のプロセスに REPLY を通知する。

## os.ui-protocol  ui_protocol.handle
関数・system/MyOS/src/ui/protocol.unsafe.mln の handle
引数 m：OS 側の要求

op（[[schema.uiop]]）を見て [[os.dom]] を変える。作ったノードは owner のプロセスのものになる。

## os.dom  DOM
置き場・system/MyOS/src/ui/dom/dom_model.model.mln
形：木（子 children、親 parent、節 Node、兄弟の順 描く順）
操作 [[os.dom-render]] 深さ優先：親を描いてから、子を兄弟の順に描く。後の兄弟ほど上に重なる｜O(節の数)
操作 [[os.dom-hit]] 最後に当たったもの：子を兄弟の順に全部たどり、点を含むもののうち最後に当たったもの（いちばん上に描いたもの）を残す｜O(節の数)

ブラウザと同じ形の DOM が、OS 側に 1 つだけある。触るのは [[ctx.service]] だけ。タイマーのノードは、時間が来ると [[os.events]] で TIMER を送る。

## os.events  app_events.push
関数・system/MyOS/src/ipc/events.unsafe.mln の push
型：void push(Pid owner, i32 id, i32 kind,
型：          i32 arg, i32 token, str text)
引数 owner：受け取るプロセス
引数 kind：EventKind の 1 つ

[[schema.event]] を owner のプロセスの列に入れる。まだ取り出されていない TIMER があれば、重ねて入れない。アプリは OS_CALL の POLL で受け取る。

## os.key-input  dom_widgets.dispatch_key_event
関数・system/MyOS/src/ui/dom/dom_widgets.mln の dispatch_key_event
引数 type：KeyEventType の 1 つ（DOWN・UP・CHAR）
引数 code：キーか文字のコード
引数 mods：Shift・Ctrl・Alt の印

[[ctx.service]] が、カーネルのキーの列（[[kernel.keyboard]]）から 1 つずつ取り出して呼ぶ。DOWN なら先にメニュー・ダイアログ・Tab・アプリの @key を見る。残りはフォーカスのあるノードへ行き、TextInput と TextArea なら [[os.dom]] の文字を変えて、持ち主のアプリに CHANGE を、TextArea なら CARET も [[os.events]] で送る。

## os.proc-stats  proc_stats.fill
関数・system/MyOS/src/proc/stats.unsafe.mln の fill
引数 out：書き込む先

集める前に [[kernel.cpu-time]] で今までの分を足すので、合計と内訳が合う。PROC_STATS の処理が、できた ProcStats をユーザメモリへ書き戻す。

## os.submit  request_channel.submit
関数・system/MyOS/src/ipc/channel.unsafe.mln の submit
中の紙：os.submit
引数 request：OS 側の値だけになった要求
引数 reply_channel：返事を入れる、プロセスごとの channel
返す：列に入ったら true。満杯なら false

[[schema.request]] を返事の channel と合わせて 24 語に詰め、[[os.request-ring]] に入れる。入ったら SERVICE を通知して [[ctx.service]] を起こす。

## gateway.read  read_user_request
関数・system/MyOS/src/ipc/gateway.unsafe.mln の read_user_request
引数 user_request：アプリのメモリの Request
引数 request：書き込む、OS 側の Request

ユーザメモリから 15 語を 1 語ずつ読み、[[schema.request]] に戻す。

## gateway.owner  owner = pid
関数・system/MyOS/src/ipc/gateway.unsafe.mln の request
型：request.owner = (i32)pid;

アプリが owner に何を書いていても、OS_CALL を呼んだプロセスの pid で上書きする。ほかのプロセスは名乗れない。

## gateway.copy  copy_request_strings
関数・system/MyOS/src/ipc/gateway.unsafe.mln の copy_request_strings
引数 slot_index：呼んだプロセスの枠
引数 request：s0・s1 がまだアプリのアドレスの Request

s0（1,024 B まで）と s1（128 B まで）を [[gateway.slots]] に写し、Request の s0・s1 をその写しに差し替える。

## gateway.stage  stage_request_outputs
関数・system/MyOS/src/ipc/gateway.unsafe.mln の stage_request_outputs
引数 slot_index：呼んだプロセスの枠
引数 request：書き込み先を差し替える Request

結果の書き込み先を [[gateway.slots]] の受け皿に差し替え、アプリ側の元の場所を覚えておく。返事の時に、そこへ書き戻す。差し替えるのは TEXT_COPY の出力先と、0 でなく result_size が 1 以上の result_out（書き戻すのは 64 B まで）。そうでない result_out は 0 にするので、結果を返す op は MISSING_RESULT になる。

## gateway.slots  gateway_slots[i]
置き場・system/MyOS/src/ipc/gateway.unsafe.mln の GatewaySlot
形：表（枠 gateway_slots、鍵 slot_index）
フィールド reply_ch：返事を入れる channel
フィールド event_ch：イベントを入れる channel
フィールド events_bound：イベントの channel を結んだか
フィールド s0：1 つ目の文字列の写し（1,024 B）
フィールド s1：2 つ目の文字列の写し（128 B）
フィールド out：TEXT_COPY の出力の受け皿（4,096 B）
フィールド out_user：出力を書き戻す、アプリ側の場所
フィールド out_cap：出力の上限
フィールド result：result_out の代わりの受け皿（64 B）
フィールド result_user：結果を書き戻す、アプリ側の場所
フィールド result_size：書き戻す長さ（64 B まで）
フィールド pending：返事をまだ受け取っていない要求があるか

プロセスごとに 1 つ（16 個まで）ある、OS 側の受け皿。service task は、アプリのメモリではなくここだけを見る。受け皿が 1 組なので、プロセスが一度に出せる要求は 1 つ（[[gateway.busy]]）。

## gateway.full  満杯なら印を付けて false
関数・system/MyOS/src/ipc/gateway.unsafe.mln の request

[[os.submit]] が false を返したら（要求の列が満杯）、scheduler.arm_notification(REQUEST_SPACE) で印を付けて false を返す。OS_CALL は 0 を返し、アプリの [[lib.transport]] は REQUEST_SPACE を待って出し直す。[[os.serve]] は列から 1 つ取り出すたびに REQUEST_SPACE を通知する。

## gateway.busy  返事待ちなら断る
関数・system/MyOS/src/ipc/gateway.unsafe.mln の request

前の要求の返事をまだ REPLY で受け取っていなければ（[[gateway.slots]] の pending）、何も読まずに REQUEST_SPACE の印を付けて false を返す。アプリの [[lib.transport]] は [[gateway.full]] のときと同じく待って出し直す。reply は返事を渡すと pending を下ろし、そのプロセスに REQUEST_SPACE を通知する。これで 2 つ目の要求が 1 つ目の文字列や書き込み先を上書きすることも、受け取られない返事で返事の channel が溢れて [[os.serve]] が止まることもない。

## channel.encode  encode_request_words
関数・system/MyOS/src/ipc/channel.unsafe.mln の encode_request_words

[[schema.request]] を 0〜14 語目に、返事の channel を 15 語目に書く。

## channel.words  words[24]
置き場・system/MyOS/src/ipc/channel.unsafe.mln の submit
フィールド words[0..14]（i32）：Request の 15 語
フィールド words[15]（i32）：返事を入れる channel
フィールド words[16..23]（i32）：使わない

IPC の 1 通は 24 語。submit の中だけで使う、その場の配列。

## os.dom-render  dom_render.render
関数・system/MyOS/src/ui/dom/dom_render.mln の render
引数 n：描く節

見えない節はその下ごと飛ばす。描き直す範囲（damage）に入る節だけ描き、子は範囲の外でも訪ねる。子を切り抜く節は、外ならそこで止める。

## os.dom-hit  dom_hit_test.hit_row
関数・system/MyOS/src/ui/dom/dom_hit_test.mln の hit_row
引数 n：調べる節
引数 px：点の x
引数 py：点の y
返す：いちばん上の、当たる節。無ければ None

入力をどの節に届けるかを決める。見えない節と、子を切り抜く節の外は飛ばす。

## os.net-init  net.init
関数・system/MyOS/src/net/net.unsafe.mln の init
返す：アドレスが決まれば true。MAC の最後のバイトが 0 か 255 なら false（ネットワークは無い）

起動の時、カードのリンクがあれば 1 回呼ぶ。MAC を読み、10.0.0.N/24 を自分のアドレスにする。N は MAC の最後のバイトで、DHCP は無い。02:00:00:00:00:01 なら 10.0.0.1。
ログに「net: eth0 mac 02:00:00:00:00:01 inet 10.0.0.1/24」を 1 行出す。N が 0 か 255（ネットワーク自身とブロードキャスト）なら、その理由を 1 行で言ってネットワーク無しにする。だから MyOS の 2 台には、最後のバイトが違い、00 でも ff でもない MAC が要る。
起動はこのあと [[os.net-thread]] を 16 KiB のスタックで始める。始められなければ net.down() でネットワークを止め、どのサービスも NoNetwork を答える。

## os.net-thread  net.run
関数・system/MyOS/src/net/net.unsafe.mln の run

ネットワークのスレッド（[[ctx.net]]）。KernelSignal::NET を arm してから、[[kernel.net-ring]] の frame を 4 つまで [[os.net-receive]] で処理し、タイマー（[[os.net-timers]]）を見る。リングが空なら、次の期限か NET の通知まで眠る。空でなければ眠らずに続ける。
1 回に 4 つまでなのは、送り続ける相手がいても、ARP の問い直し、ping の期限、UDP の受信の期限を止めないため。pop が空いた枠にカードの次の frame を引き取るので、相手が送り続ける限りリングは空にならない。
frame は 1 つずつ割り込みを止めて処理し、返事は frame がまだ枠にある間に送り終えてから pop する。割り込みは echo 要求 1 つで約 44,000 命令、1514 B の frame で約 50 万命令待たされ、時計が 32 tick より遅れればその分の tick は数えられない。単純さのために残した弱いところ。

## os.net-receive  net.receive
関数・system/MyOS/src/net/net.unsafe.mln の receive
引数 frame：リングの枠にある frame（宛先 MAC から）

1 つの frame を、答えるか、届けるか、1 つの理由で捨てて数える（[[schema.net-counters]]）。14 B 未満は short、IPv4 と ARP 以外の EtherType は unsupported、宛先 MAC が自分でもブロードキャストでもなければ not_for_us、送り主 MAC が自分でも not_for_us。
ARP は [[os.net-arp]] へ。IPv4 は版 4、IHL 5、header の checksum、Total Length、断片でないことを確かめる。宛先が自分の IP でなければ not_for_us、送り主が 1 台のホストの持てるアドレス（0.0.0.0、自分、10.0.0.0、10.0.0.255、127/8、224 以上でない）でなければ unsupported（RFC 1122 3.2.1.3）。TTL は見ない（3.2.1.7：ホストは TTL が小さいだけで捨ててはならない）。
ICMP の echo 要求は [[os.net-echo]] へ、echo 返事は [[os.net-echo-reply]] へ、UDP は宛先の port の列へ（[[os.net-ports]]）。

## os.net-arp  net.receive_arp
関数・system/MyOS/src/net/net.unsafe.mln の receive_arp
引数 payload：frame の payload（ARP の 28 B と詰め物）

ARP を受ける（RFC 826）。自分の IP 宛ての要求には、送り主の MAC へ返事を送る。自分宛ての要求と返事からは送り主を [[os.net-arp-cache]] に覚え、その宛先を待っていた packet（[[os.net-arp-wait]]）を Ethernet header を書いて送り出す。
送り主の MAC はほかの 1 枚のカードのもの（ブロードキャスト、マルチキャスト、全部 0、自分ではない）、送り主の IP は 0.0.0.0 か 1 台のホストのものでなければ捨てる。0.0.0.0 からの probe（RFC 5227）には答えるが覚えない。覚えるのは 10.0.0.0/24 の送れる相手だけ。
ほかの宛ての packet は、キャッシュがすでに持つ送り主の MAC だけを新しくする（RFC 826 の merge。新しくは入れない）。だから MAC を変えたと知らせるホスト（gratuitous ARP）には、それからそちらへ送る。

## os.net-arp-cache  ARP キャッシュ
置き場・system/MyOS/src/net/arp.mln の ArpCache
形：表（枠 entries、鍵 ip、空き used が false）
フィールド entries[8]：対応（ip、mac、confirmed）。順番は無い
操作 lookup：ip の対応を探す。confirmed から LIFETIME_TICKS を過ぎていれば、その場で消して無いと答える｜O(8)
操作 insert：同じ ip の対応を新しくする。無ければ空きか古くなったものに、全部新しければ一番古いものに入れる｜O(8)

IPv4 アドレスと MAC の対応を 8 個まで覚える（g_arp）。1 つは、それを教えたか新しくした ARP packet から 60 s 信じる（LIFETIME_TICKS = 60000 tick。RFC 1122 2.3.2.1 は古い対応を捨てる仕組みを求める）。
古くなったかは使う時（lookup、insert）にだけ見て、掃除はしない。60 s は定数で、変えられない。tick は差で比べるので、tick の数が一周しても正しい。

## os.net-arp-wait  ARP を待つ packet
置き場・system/MyOS/src/net/net.unsafe.mln の ArpWait
形：表（枠 g_waits、鍵 ip、空き used が false）
フィールド used：使っている枠か
フィールド ip：宛先
フィールド tries：送った ARP 要求の数
フィールド next_tick：次の要求を出す tick。3 回出したあとなら、あきらめる tick
フィールド length：frame の長さ（Ethernet header を含む）
フィールド protocol：IPv4 の Protocol。送った時に数えるため
フィールド ping：その packet である ping の枠。無ければ -1

宛先の MAC を ARP で聞いている間、packet を置いておく 4 つの枠（g_waits と、frame を入れる g_wait_frames）。宛先ごとに 1 つで、同じ宛先への新しい packet は古い方と入れ替わる（古い方は失われる）。
答えが来れば [[os.net-arp]] が送り出す。要求は 250 tick ごとに 3 回まで出し、それでも答えが無ければ（最初から 750 tick）[[os.net-timers]] が packet を捨て、その ping を Unreachable にする。4 つが全部ほかの宛先を待っていれば、送り手は NoSlot を受け取る。

## os.net-send-ip  net.send_ip
関数・system/MyOS/src/net/net.unsafe.mln の send_ip
引数 destination：宛先。送れる相手
引数 ip_length：IPv4 header からの長さ
引数 protocol：IPv4 の Protocol
引数 ping：その packet である ping の枠。無ければ -1
返す：送ったか待たせたら Ok。待ちの枠が全部ほかの宛先なら NoSlot

送り場（g_tx）に組んだ IPv4 packet を送る。宛先の MAC が [[os.net-arp-cache]] にあれば、Ethernet header を書いてすぐ [[kernel.net-send]] へ。無ければ（古くなっていても）packet を [[os.net-arp-wait]] に写し、ARP 要求をブロードキャストして、スレッドを起こす（問い直しの期限のため）。同じ宛先をもう聞いているなら、要求は増やさない。

## os.net-ping  net.ping
関数・system/MyOS/src/net/net.unsafe.mln の ping
引数 owner：呼んだプロセス。pid の下 16 bit が echo 要求の Identifier になる
引数 destination：宛先
引数 sequence：Sequence Number、0〜65535
返す：Ok。または NoNetwork、BadArgs、Unreachable、NoSlot

NET_PING。宛先が 10.0.0.0/24 の送れる相手（.0、.255、自分でない）でなければ、何も送らずに Unreachable。ping の枠（8 つ）を取り、echo 要求（data 56 B：0 から 55）を組み、時刻と期限（1000 tick 後）を記録して [[os.net-send-ip]] に渡す。期限のためにスレッドを起こす。
同じプロセスの同じ Sequence Number の前の ping は忘れる。答えは [[os.net-ping-result]] で受け取る。

## os.net-ping-result  net.ping_result
関数・system/MyOS/src/net/net.unsafe.mln の ping_result
引数 owner：送ったプロセス
引数 sequence：その ping の Sequence Number
返す：返事（[[schema.ping-reply]]）。または Pending、TimedOut、Unreachable、BadArgs（その番号の ping が無い）、NoNetwork

NET_PING_RESULT。ping がまだ待っていれば Pending（期限を過ぎていれば TimedOut）。決まった答えを返すと、その ping の枠を空ける。
Pending の時は [[os.net-syscall]] が呼んだスレッドの ProcessSignal::NET を arm する。答えが変わった時にスタックがそのプロセスへ通知するので、呼び手は眠って待てる。

## os.net-echo  net.answer_echo
関数・system/MyOS/src/net/net.unsafe.mln の answer_echo
引数 link：要求が来た frame
引数 packet：その IPv4 packet
引数 echo：echo 要求

echo 要求に、同じ Identifier、Sequence Number、data の echo 返事で答える。宛先は要求の frame の送り主の MAC で、ARP キャッシュは見ない。送り主の MAC がほかの 1 枚のカードのものでなければ答えない。
IPv4 header は DF、TTL 64、Identification は送るたびに 1 つ増える数。返事は要求と同じ長さになる（98 B の要求なら 98 B）。

## os.net-echo-reply  net.receive_echo_reply
関数・system/MyOS/src/net/net.unsafe.mln の receive_echo_reply
引数 packet：その IPv4 packet
引数 echo：echo 返事

echo 返事を、待っている ping に合わせる。Identifier（持ち主の pid の下 16 bit）、Sequence Number、送り主の IP が合う ping を Replied にし、往復時間（NET_PING から今まで、カーネルの時計の単位、1 tick = 256）、TTL、ICMP の長さを書いて、持ち主のプロセスに ProcessSignal::NET を通知する。
合う ping が無ければ not_for_us に数えて捨てる。遅れて来た返事や、2 つ目の返事もここで捨てる。

## os.net-timers  net.run_timers
関数・system/MyOS/src/net/net.unsafe.mln の run_timers
返す：次に期限が来る tick。何も待っていなければ 0

期限の来たものを片付ける。ARP の待ち（[[os.net-arp-wait]]）は 250 tick ごとに問い直し、3 回答えが無ければ packet を捨てて ping を Unreachable に。ping は 1000 tick で TimedOut に。UDP の受信の期限が来たら、次の受信が TimedOut を返すようにする。どれも持ち主に ProcessSignal::NET を通知する。
tick は差で比べる。期限の 0 は「無し」の意味なので、0 に当たる期限は 1 にする（1 tick 遅れる）。

## os.net-ports  UDP の port
置き場・system/MyOS/src/net/net.unsafe.mln の UdpPort
形：表（枠 g_ports、鍵 port、空き used が false）
フィールド used：使っている枠か
フィールド port：番号
フィールド owner：持っているプロセス
フィールド head：列の一番古いデータグラムの位置
フィールド count：列にあるデータグラムの数
フィールド waiting：期限のある受信が待っている
フィールド deadline：その期限の tick
フィールド expired：期限が来た。次の受信は TimedOut

プロセスが持つ UDP の port（機械全体で 8 つ）と、届いたデータグラムの列（port ごとに 4 個 × 512 B）。0 を頼むと 49152 から空いた番号を順に渡す。プロセスが終わると port は返る。
受信の期限は port に 1 つで、受けるスレッドごとではない。だから 1 つの port で受けるスレッドは 1 本にする。期限の無い受信はほかのスレッドの期限を消し、期限切れは先に聞いたスレッドの受信を終わらせる。

## os.net-syscall  net_syscall.handle
関数・system/MyOS/src/net/syscall.unsafe.mln の handle
引数 caller：呼んだプロセス（カーネルが付ける）
引数 service：NET_INFO から NET_UDP_CLOSE のどれか
引数 args：ユーザメモリの引数の記録
返す：扱ったら Ok。知らない service なら UnknownService

ネットワークのシステムコールの境界。[[os.router]] が NET_* をここへ回す。記録は自分の service の番号でだけ読み（accept）、user_memory で写す。result_out、送る data、受け皿の範囲を、スタックが何かする前に全部確かめるので、範囲が呼んだプロセスのものでなければ、何も送らず、何も取らない。
答えが Pending なら呼んだスレッドの ProcessSignal::NET を arm し、決まった答えなら外す。割り込みを止めて走るので、答えと arm の間に通知が来て失われることは無い。プロセスが終わると、その port と ping を手放す（process_gone）。
