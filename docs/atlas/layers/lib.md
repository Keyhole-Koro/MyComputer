# ライブラリ（SDK・MyStdLib）

## lib.send-text  elements.send_text
関数・system/MyAppFramework/src/elements.mln の send_text
引数 id：変えるノード
引数 value：新しい文字

Label_text などの属性のフックが、値が変わった時だけ呼ぶ。[[schema.request]] を UI・SET_TEXT で作り、a0 にノード、s0 に文字を入れて、runtime.send から [[lib.transport]] へ渡す。

## lib.transport  app_transport.request
関数・system/MyAppFramework/src/runtime/transport.unsafe.mln の request
引数 m：送る要求
返す：返事の 1 語。runtime.send が RequestStatus に直す

[[kernel.os-call]] の REQUEST で列に入れ、REPLY で返事を待つ。列が満杯なら REQUEST_SPACE の通知を待ってやり直す。

## lib.next  runtime.next
関数・system/MyAppFramework/src/runtime/runtime.unsafe.mln の next
返す：Idle・Handled・Open・Close のどれか

OS_CALL の POLL で [[schema.event]] を 1 つ受け取り、ノードと種類から登録されたハンドラを探して呼ぶ。

## lib.process-stats  process.stats
関数・toolchain/MyStdLib/hosted/process.unsafe.mln の stats
返す：全部のプロセスと CPU の時間

OS_CALL の PROC_STATS で OS に聞く。何も変えないので、どのプロセスからでも、全部のプロセスについて答える。

## lib.net-info  net.info
関数・toolchain/MyStdLib/hosted/net.unsafe.mln の info
返す：インターフェイス（[[schema.net-info]]）。ネットワークが無ければ NoNetwork

OS_CALL の NET_INFO で、MAC、IPv4 アドレス、スタックの数えたものを聞く。ip が出し、ping は最初にこれでネットワークがあるか確かめる。答えの置き場を先に NoNetwork にしておくので、OS が断った呼び出しも「ネットワークが無い」と読める（ほかの net の関数も同じ）。

## lib.net-ping-send  net.ping_send
関数・toolchain/MyStdLib/hosted/net.unsafe.mln の ping_send
引数 ip：宛先。書いた順の 1 語（10.0.0.2 は 0x0A000002）
引数 sequence：Sequence Number、0〜65535
返す：送ったか ARP を待っていれば Ok。NoNetwork、Unreachable、NoSlot、BadArgs

[[schema.net-ping-args]] を詰めて OS_CALL の NET_PING を呼ぶ。待たずにすぐ戻る。

## lib.net-ping-result  net.ping_result
関数・toolchain/MyStdLib/hosted/net.unsafe.mln の ping_result
引数 sequence：その ping の Sequence Number
返す：返事（[[schema.ping-reply]]）。または TimedOut、Unreachable、BadArgs、NoNetwork

OS_CALL の NET_PING_RESULT を、Pending でなくなるまで繰り返す。Pending は OS がこのスレッドの ProcessSignal::NET を arm したしるしなので、間は sys_wait_notification でそれを待って眠る。答えが変わった時に OS が通知するので、待つ間に何度も聞かない。

## lib.net-udp-recv  net.udp_recv
関数・toolchain/MyStdLib/hosted/net.unsafe.mln の udp_recv
引数 port：このプロセスの port
引数 timeout_ticks：待つ最長の tick。0 以下なら来るまで
返す：データグラム（UdpMessage：送り主、port、長さ、512 B の data）。または TimedOut、NoPort、NoNetwork

OS_CALL の NET_UDP_RECV を、Pending でなくなるまで繰り返し、間は ProcessSignal::NET を待つ。期限は最初の Pending から数え、スタックのスレッドが TimedOut にする。期限は port に 1 つなので、1 つの port で受けるスレッドは 1 本にする（[[os.net-ports]]）。
