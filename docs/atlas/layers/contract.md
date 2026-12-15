# 契約（データの形）（contracts/ の .contract.mln）

## schema.request  Request
構造体・contracts/myapp/message.contract.mln の Request
フィールド domain：UI か APP（shell）
フィールド op：UI なら UiOp の 1 つ
フィールド owner：gateway が呼んだプロセスの pid で上書きする。アプリは名乗れない
フィールド a0 … a5：op ごとの引数（6 語）。SET_TEXT は a0 = ノード
フィールド *s0：文字列。gateway が OS 側にコピーする（1,024 B まで）
フィールド *s1：2 つ目の文字列。同じくコピーする（128 B まで）
フィールド result_out：結果の書き込み先。0 でなく result_size が 1 以上なら、gateway が OS 側の buffer に差し替え、返事で書き戻す。そうでなければ 0 にする
フィールド result_size：書き戻す長さ（64 B まで）
フィールド s0_len：s0 の長さ。文字列は NUL で終わらない
フィールド s1_len：s1 の長さ

アプリが OS に出す要求の封筒。データだけで、関数は持たない。SDK と MyOS の両方がこの契約を import する（[[policy.sdk-no-myos]]）。

## schema.event  Event
構造体・contracts/myapp/message.contract.mln の Event
フィールド owner：受け取るプロセス
フィールド id：ノード（runtime では NodeId）
フィールド kind：CLICK・TIMER・KEY など
フィールド arg：種類ごとの値
フィールド token：KEY では、登録したキーの番号
フィールド text[64]：OPEN のパスなど。中に持つので、取り出した後も生きている

OS からアプリに届く知らせ。[[os.events]] が入れ、[[lib.next]] が取り出す。

## schema.procstats  ProcStats
構造体・contracts/myos/process-args.contract.mln の ProcStats
フィールド cpu：CPU の時間の内訳
フィールド total_pages：プロセスとページ表に使える 4 KiB ページ
フィールド free_pages：そのうち空いている数
フィールド count：procs の使っている数
フィールド procs[16]：プロセスごと。プロセス表の順

PROC_STATS が返す、全部のプロセスと CPU の時間とメモリ。

## schema.cputimes  CpuTimes
構造体・contracts/myos/process-args.contract.mln の CpuTimes
フィールド total：全部の時間
フィールド idle：走るものが無いか、OS のスレッドが待っているだけの時間
フィールド kernel：OS 自身のスレッド（デスクトップ、ファイルシステムなど）の時間
フィールド kernel_threads：OS 自身のスレッドの数

起動からの CPU の時間の行き先。単位は時計の 1/256 tick で、一周するので差で読む。

## schema.procinfo  ProcInfo
構造体・contracts/myos/process-args.contract.mln の ProcInfo
フィールド pid：
フィールド parent：親の pid
フィールド activity：何をしているか
フィールド threads：スレッドの数
フィールド cpu_time：始まってから走った時間（1/256 tick、一周する）
フィールド pages：使っている 4 KiB ページ
フィールド name：実行ファイルの名前

1 つのプロセスの様子と、かかっているもの。

## schema.event-kind  EventKind
列挙・contracts/myapp/message.contract.mln の EventKind
値 NONE：
値 CLICK：
値 CHANGE：
値 ACTIVATE：
値 TIMER：タイマーのノードの 1 回
値 KEY：token に登録したキー
値 CLOSE：
値 OPEN：text にパス
値 CARET：arg = 行 << 16 | 桁

[[schema.event]] の種類。

## schema.request-domain  RequestDomain
列挙・contracts/myapp/message.contract.mln の RequestDomain
値 NONE：
値 UI：UI の要求（[[os.ui-protocol]]）
値 APP：アプリの起動など（shell）

[[schema.request]] をどこが受けるか。

## schema.request-status  RequestStatus
列挙・contracts/myapp/message.contract.mln の RequestStatus
値 OK：
値 INVALID_DOMAIN：
値 INVALID_OPERATION：
値 MISSING_RESULT：結果を返す op に、結果の書き込み先が無い

1 つの要求の結果。

## schema.uiop  UiOp
列挙・contracts/myapp/ui.contract.mln の UiOp
値 NONE：
値 SET_TEXT：(ノード, s0)
値 TEXT_COPY：
値 SET_CHECKED：
値 INPUT_SET：
値 AREA_APPEND：
値 LIST_SET_ITEMS：
値 LIST_SELECT：
値 GRAPH_SET：(ノード, a1 = 系列 0 か 1, s0 = % を空白で区切る)
値 …：ADD_STYLE、FOCUS、CREATE_WINDOW など
値 CREATE_TIMER：(a0 = 間隔) 1 回ごとに TIMER イベント
値 …：ほかの CREATE_*

UI の要求の op。[[schema.request]] の op に入る。

## schema.os-service  OsService
列挙・contracts/myos/services.contract.mln の OsService
値 NONE：
値 REQUEST：(Request*) → 1 で列に入った、0 で満杯
値 REPLY：(i32 *out) → 1 で返事あり
値 POLL：(Event*) → 1 でイベントあり
値 …：FS_OPEN から FS_IS_DIR まで、ファイルの 11 個
値 PROC_SPAWN：
値 …：PROC_BIND から PROC_FEED まで 5 個
値 PROC_STATS：(ProcStatsArgs) 全部のプロセスと CPU の時間
値 PROC_ARGS：
値 LOG：
値 NET_INFO：(NetInfoArgs) インターフェイスと数えたもの（[[schema.net-info]]）
値 NET_PING：(NetPingArgs) echo 要求を 1 つ送る（[[schema.net-ping-args]]）
値 NET_PING_RESULT：(NetPingResultArgs) その返事。まだなら Pending（[[schema.net-ping-result-args]]）
値 …：NET_UDP_BIND から NET_UDP_CLOSE まで、UDP の 4 個

OS_CALL で頼めることの一覧。アプリから見た OS の API はこれだけ。ネットワークの NET_* は LOG のあとに足した（前の番号は変えない）。どれも記録が net-args.contract.mln にあり、答えは result_out に書かれる。

## schema.net-ping-args  NetPingArgs
構造体・contracts/myos/net-args.contract.mln の NetPingArgs
フィールド destination：ping する IPv4 アドレス。書いた順の 1 語（10.0.0.2 は 0x0A000002）
フィールド sequence：echo 要求の Sequence Number、0〜65535。同じ番号の前の ping は忘れる
フィールド *result_out：答え（Result<_, NetError>）を書く、呼んだプロセスのメモリ

NET_PING の記録。echo 要求を 1 つ送って（宛先の MAC が分からなければ ARP を待たせて）すぐ答える。data は 56 B、Identifier は呼んだプロセスの pid の下 16 bit。返事は NET_PING_RESULT で聞く。

## schema.net-ping-result-args  NetPingResultArgs
構造体・contracts/myos/net-args.contract.mln の NetPingResultArgs
フィールド sequence：聞く ping の Sequence Number
フィールド *result_out：答え（Result<PingReply, NetError>）を書く所

NET_PING_RESULT の記録。答えは返事（[[schema.ping-reply]]）か、Pending（ProcessSignal::NET が arm された。待ってからもう一度聞く）、TimedOut（1000 tick で返事が無い）、Unreachable（誰も ARP に答えない）。決まった答えを返すと、その ping は忘れられる。

## schema.ping-reply  PingReply
構造体・contracts/myos/net-args.contract.mln の PingReply
フィールド rtt：往復時間。NET_PING から返事がスタックに届くまで（ARP を待った時間も入る）、カーネルの時計の単位（1 tick = 256）
フィールド ttl：返事の IPv4 の Time to Live
フィールド bytes：返事の ICMP の長さ。header 8 B と data（ふつう 64）

echo 返事 1 つ。ping はこれを「64 bytes from 10.0.0.2: icmp_seq=1 ttl=64 time=3.00 ms」と出す。

## schema.net-error  NetError
列挙・contracts/myos/net-args.contract.mln の NetError
値 NoNetwork：ネットワークが無い（カードが無い、リンクが無い、アドレスにならない MAC、スレッドが無い）
値 Pending：まだ。ProcessSignal::NET が arm されたので、待ってからもう一度聞く
値 TimedOut：期限までに答えが来なかった
値 Unreachable：誰もそのアドレスに ARP で答えなかった。または送れる相手でない（ネットワークの外、.0、.255、自分。ループバックは無い）
値 PortInUse：その port はもう使われている（呼んだプロセス自身のものでも）
値 NoPort：呼んだプロセスはその port を持っていない
値 NoSlot：枠が全部使われている（port、ping、ARP を待つ packet）
値 TooLong：1 つのデータグラム（512 B）より長い
値 BadArgs：port や Sequence Number が範囲の外、またはその番号の ping が無い

ネットワークのサービスが頼まれたことをしなかった理由。Describe を持ち、プログラムは「ping: no network」のように説明を出す。

## schema.net-info  NetInfo
構造体・contracts/myos/net-args.contract.mln の NetInfo
フィールド mac[6]：カードの MAC アドレス。送る順
フィールド address：IPv4 アドレス。10.0.0.N（N は MAC の最後のバイト）
フィールド prefix_length：ネットワークを表すビットの数。24（10.0.0.0/24）
フィールド counters：スタックが起動から数えたもの（[[schema.net-counters]]）

インターフェイス eth0。NET_INFO が返し、ip が出す。

## schema.net-counters  NetCounters
構造体・contracts/myos/net-args.contract.mln の NetCounters
フィールド rx_frames：スタックがカードから取った frame
フィールド tx_frames：カードが受け取った、送る frame
フィールド arp_in：受けた ARP の要求と返事
フィールド arp_out：送った ARP の要求と返事
フィールド icmp_in：受けた echo の要求と返事
フィールド icmp_out：送った echo の要求と返事
フィールド udp_in：port に届いたデータグラム
フィールド udp_out：送ったデータグラム
フィールド short_frames：捨てた：header より短い、長さの欄が packet に合わない
フィールド bad_checksum：捨てた：IPv4、ICMP、UDP の checksum が合わない
フィールド not_for_us：捨てた：ほかの MAC や IP 宛て、自分の MAC から、待つ ping の無い echo 返事
フィールド unsupported：捨てた：扱わない種類、ほかの 1 枚のカードのものでない送り主 MAC、1 台のホストが持てない送り主のアドレス
フィールド no_port：捨てた：誰も持たない port へのデータグラム
フィールド queue_full：捨てた：port の列が満杯、または 512 B を超える
フィールド card_overruns：カードが列のあふれを報告した回数。1 回が何枚かは分からないので、下限

スタックがカードから取った frame は、どれも 1 つの *_in に数えるか、1 つの理由で捨てたものとして数える。ip の dropped は not_for_us を除いた合計（ほかのホスト宛ては線のふつうの行き来）。

## schema.process-signal  ProcessSignal
列挙・contracts/myos/syscall.contract.mln の ProcessSignal
値 STDIN：行がプロセスの stdin の列に入った（SYS_READ が arm する）
値 CHILD：子が終わり、受け取れる（PROC_EXITED が arm する）
値 NET：プロセスの ping か port に知らせがある（NET_* の Pending の答えが arm する）

プロセスのスレッドが SYS_WAIT_NOTIFICATION で待つ通知のビット（8、16、2048）。ビットはスレッドごとに 1 組で、アプリの TransportSignal（1、2、4）とカーネルの [[kernel.kernel-signal]]（32 から 1024）と分け合う。
