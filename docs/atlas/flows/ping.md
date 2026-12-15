# ping を 1 回
A で ping -c 1 10.0.0.2 を打ってから、返事の 1 行が出るまで（つないだ 2 台。A の ARP キャッシュは空）
はじめ：1
学ぶ：第 13 章「ネットワーク」 learn-network.html

文脈 [[ctx.user]] ping presult：A の ping のプロセス（ユーザ空間） ｜時系列 A：ping
文脈 [[ctx.syscall]] nping nresult：A：OS_CALL の中 ｜短く OS_CALL の中 ｜位置 br ｜時系列 A：OS_CALL
文脈 [[ctx.irq]] drainB ringB：B：割り込みの中 ｜位置 tr ｜時系列 B：割り込み
文脈 [[ctx.net]] threadA threadB：ネットワークのスレッド ｜位置 tr ｜時系列 スレッド
文脈 [[ctx.emu]] cardA cardB：エミュレータ（ホストの上） ｜位置 bl ｜時系列 エミュレータ

箱 ping [[app.ping]] main() ｜名前空間 app ｜説明 A：ping -c 1 10.0.0.2
箱 presult [[lib.net-ping-result]] ping_result(seq) ｜略 ping_result ｜名前空間 net ｜説明 返事まで眠る
箱 nping [[os.net-ping]] ping() ｜略 net.ping ｜名前空間 net ｜説明 NET_PING
箱 nresult [[os.net-ping-result]] ping_result() ｜略 net.ping_result ｜名前空間 net ｜説明 NET_PING_RESULT
箱 cache [[os.net-arp-cache]] ARP キャッシュ ｜説明 A：IP → MAC を 60 s
箱 waits [[os.net-arp-wait]] ARP を待つ packet ｜説明 A：宛先ごとに 1 つ ｜段 1
箱 threadA [[os.net-thread]] run() ｜略 A の run() ｜名前空間 net ｜説明 A のスレッド ｜段 1
箱 threadB [[os.net-thread]] run() ｜略 B の run() ｜名前空間 net ｜説明 B のスレッド ｜段 1
箱 sendA [[kernel.net-send]] send(addr, len) ｜略 send ｜名前空間 net_device ｜説明 A：カードに渡す ｜段 1
箱 drainB [[kernel.net-drain]] drain_hw() ｜名前空間 net_device ｜説明 B：カードからリングへ ｜段 1
箱 ringB [[kernel.net-ring]] 受信のリング ｜説明 B：16 枠 ｜段 1
箱 cardA [[emulator.net]] MyNet カード A ｜説明 02:00:00:00:00:01
箱 cardB [[emulator.net]] MyNet カード B ｜説明 02:00:00:00:00:02

1. ping → nping  syscall「OS_CALL(NET_PING)」 渡す &NetPingArgs 札なし [[lib.net-ping-send]]
   ping_send が宛先と順番を記録に詰めて OS に入り、net.ping が echo 要求を組む
   渡す値：記録のアドレスだけを渡す。中身は net_syscall がユーザメモリから写す。
2. nping → waits  書く「待たせる」 [[os.net-send-ip]]
   ARP キャッシュに 10.0.0.2 は無い。echo 要求（98 B）は待ちの枠に置く
3. sendA → cardA  書く「NET_CMD = 1」 渡す ARP 要求「60 B」 [[kernel.net-send]]
   send_ip が ARP 要求を送る。send が NET_ADDR、NET_LEN、NET_CMD を書く
4. cardA → cardB  列を通す「ARP 要求」 [[emulator.net-link]]
   その NET_CMD の書き込みの中で、カードが frame を 1 つの UDP データグラムにして B へ送る。B のエミュレータが次にソケットを見た時、B のカードの列に入る
5. nping → threadA  通知「NET」 [[os.net-ping]]
   問い直しと ping の期限を見させるため、A のネットワークのスレッドを起こす
6. presult → nresult  syscall「OS_CALL(NET_PING_RESULT)」 渡す &NetPingResultArgs 札なし [[os.net-ping-result]]
   NET_PING は Ok で戻った。答えはまだ Pending なので、ping は眠って待つ
7. cardB → drainB  割り込み「bit 10」 [[kernel.irq-net]]
   B では、カードが割り込みの原因 bit 10 を立てる。CPU は走っていたものを止めて dispatch に入り、dispatch が drain_hw を呼ぶ
8. drainB → ringB  書く「NET_CMD = 2」 [[kernel.net-drain]]
   空いた枠に写させる。リングが満杯なら、frame はカードに残す
   操作：[[kernel.net-ring]] 入れる
9. ringB → threadB  通知「KernelSignal::NET」 [[kernel.kernel-signal]]
   drain_hw が戻ると、dispatch が KernelSignal::NET を通知して、B のネットワークのスレッドを起こす
10. threadB → cardB  書く「ARP 返事」 [[os.net-arp]]
   receive_arp が A を覚えて返事を送り、それから枠を pop する
   操作：[[kernel.net-ring]] 出す
11. cardB → cache  列を通す「ARP 返事」 [[os.net-arp]]
   返事は線で A へ。同じ道で A のスレッドに届き、receive_arp が MAC を 60 s 覚える
12. threadA → sendA  呼び出し「echo 要求」 [[os.net-arp-wait]]
   待ちの枠の frame に宛先の MAC を書いて、カードに渡す。枠は空く
13. sendA → threadB  列を通す「echo 要求」 [[emulator.net-link]]
   ARP 要求と同じ道：カード、線、B のカード、割り込み、リングを通って B のスレッドへ
   操作：[[kernel.net-ring]] 入れる
14. threadB → threadA  列を通す「echo 返事」 [[os.net-echo]]
   answer_echo が同じ Identifier、Sequence Number、data で答え、同じ道で A へ
   操作：[[kernel.net-ring]] 出す
15. threadA → presult  通知「ProcessSignal::NET」 [[os.net-echo-reply]]
   receive_echo_reply が ping に合わせ、往復時間を書いて ping を起こす
16. presult → ping  戻り「Ok(PingReply)」 渡す PingReply{rtt, ttl, bytes}
   もう一度聞くと返事が来て、ping が「64 bytes from 10.0.0.2: … time=3.00 ms」を出す
