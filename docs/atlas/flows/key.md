# キーを打つ
Editor で x を打ってから、DOM の文字とタイトルが変わるまで
はじめ：1
学ぶ：第 1 章「全体像」 learn-overview.html
学ぶ：第 8 章「要求と返事」 learn-requests.html
学ぶ：第 9 章「画面」 learn-screen.html

文脈 [[ctx.irq]] irq drain：割り込みの中 ｜位置 bl
文脈 [[ctx.service]] input events serve handle：service task ｜位置 tl
文脈 [[ctx.user]] next edited send transport：エディタのプロセス（ユーザ空間）
文脈 [[ctx.syscall]] oscall gateway：OS_CALL の中 ｜短く OS_CALL の中 ｜位置 bl

箱 key [[emulator.keyboard]] キーボード ｜説明 キーの出来事の列
箱 irq [[kernel.irq-dispatch]] dispatch(sp) ｜名前空間 irq_dispatch ｜説明 割り込みの原因を見る
箱 drain [[kernel.keyboard]] drain_hw() ｜名前空間 keyboard ｜説明 カーネルの列へ移す
箱 input [[os.key-input]] dispatch_key_event(t, c, m) ｜略 dispatch_key_event ｜名前空間 dom_widgets ｜説明 フォーカスのノードへ ｜段 0
箱 dom [[os.dom]] DOM ｜中身 Window, TextArea, Label ｜段 1
箱 events [[os.events]] push(owner, id, kind…) ｜略 push ｜名前空間 app_events ｜説明 持ち主の列へ ｜段 0
箱 next [[lib.next]] next() ｜名前空間 runtime ｜説明 イベントを 1 つ処理
箱 edited [[app.editor-edited]] edited() ｜名前空間 Editor ｜説明 onEdit
箱 send [[lib.send-text]] send_text(id, s) ｜略 send_text ｜名前空間 elements ｜説明 変わった時だけ送る
箱 transport [[lib.transport]] request(m) ｜名前空間 app_transport ｜説明 送って返事を待つ
箱 oscall [[kernel.os-call]] OS_CALL ｜名前空間 syscall ｜説明 OS への入口
箱 gateway [[os.gateway]] request(pid, req) ｜略 gateway ｜名前空間 request_gateway ｜説明 pid を入れてコピー ｜段 1
箱 ring [[os.request-ring]] 要求の列 ｜中身 Request, Request, Request ｜中身の形 [[schema.request]] ｜段 1
箱 serve [[os.serve]] serve() ｜名前空間 request_channel ｜説明 取り出して振り分ける ｜段 0
箱 handle [[os.ui-protocol]] handle(m) ｜名前空間 ui_protocol ｜説明 op を実行する ｜段 0

1. key → irq  割り込み「キーが来た」
   自動操作の input.key.type が、文字 x の CHAR（コード 0x78）をキーボードの列に入れる。KEYBOARD の割り込みで、CPU は走っていたものを止めて dispatch に入る
2. irq → drain  呼び出し「列を移す」 渡す KeyEvent{type, code, mods}
   原因が KEYBOARD なので drain_hw を呼ぶ。I/O レジスタから CHAR・0x78・0 を読み、カーネルのキーの列に移す
3. drain → input  列を通す「キーの列」 渡す KeyEvent{type, code, mods}
   割り込みの終わりに service task へ切り替わる。service task はキーの列から 1 つずつ取り出して、dispatch_key_event に渡す
4. input → dom  書く「x を入れる」
   フォーカスは Editor の TextArea なので、その文字に x を入れる。アプリを通らずに、OS 側の DOM が先に変わる
5. input → events  呼び出し「変わったと知らせる」 渡す Event{owner, id, kind}
   TextArea の持ち主の Editor に CHANGE を送る。カーソルも動いたので、続けて CARET も送る
6. events → next  列を通す「CHANGE」 渡す Event{owner, id, kind}
   Editor の列に入れて、通知で起こす。Editor は OS_CALL(POLL) で 1 つ受け取る
7. next → edited  呼び出し「ハンドラを呼ぶ」
   CHANGE なので、onEdit に書いた edited() を呼ぶ。打った文字は渡さない
8. edited → send  呼び出し「タイトルが変わった」
   dirty にして retitle し、タイトルが「*Untitled - Editor」になる。ハンドラが戻ると、Window の title のフックが send_text を呼ぶ
9. send → transport  呼び出し「詰める」 渡す Request{domain, op, a0, *s0}
   UI・SET_TEXT・ウィンドウ・「*Untitled - Editor」を Request に詰め、runtime.send から app_transport.request へ
10. transport → oscall  syscall「OS_CALL(REQUEST)」 渡す &Request 札なし
   OS_CALL(REQUEST) で OS に入る
   渡す値：Request のアドレスだけを渡す。中身は [[os.gateway]] がユーザメモリから読む。
11. oscall → gateway  呼び出し「pid を付ける」
   カーネルが pid を付けて os_call_router に渡し、REQUEST は request_gateway.request へ
12. gateway → ring  列を通す「並べる」 渡す Request{owner, *s0}
   owner を pid で上書きし、文字列を OS 側にコピーして、列に並べる
   操作：[[os.request-ring]] 入れる
13. ring → serve  通知「SERVICE で起こす」
   並べたら、SERVICE の通知で service task を起こす
14. serve → handle  呼び出し 渡す Request{domain, op}
   列から取り出し、domain が UI なので ui_protocol.handle へ
   操作：[[os.request-ring]] 出す
15. handle → dom  書く「タイトルを書き換える」
   op が SET_TEXT なので、ウィンドウのタイトルを「*Untitled - Editor」にする
16. serve → transport  戻り「結果と REPLY」 渡す i32「i32（runtime.send が RequestStatus に直す）」 札なし
   結果を返事の channel に入れ、REPLY で Editor を起こす。Editor は OS_CALL(REPLY) で受け取る
