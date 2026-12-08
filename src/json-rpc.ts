/*

Verto FreeSWITCH interface

Copyright (c) 2019 Roman Yerin <r.yerin@640kb.co.uk>

All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:
    * Redistributions of source code must retain the above copyright
      notice, this list of conditions and the following disclaimer.
    * Redistributions in binary form must reproduce the above copyright
      notice, this list of conditions and the following disclaimer in the
      documentation and/or other materials provided with the distribution.
    * Neither the name of the <organization> nor the
      names of its contributors may be used to endorse or promote products
      derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL <COPYRIGHT HOLDER> BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

*/

/*

Interface to JSON RPC Client constructor

*/

interface JsonRpcClientParams {
  socketUrl   : string
  ajaxUrl?    : string
  onmessage?    : {(event:Object):void}
  login     : string
  passwd      : string
  sessid?     : string
  loginParams?  : Object
  userVariables?  : Object
}

/*

Interface to JSON RPC requests

*/

interface JsonRpcRequest {
  id    : number
  jsonrpc : string
  method  : string
  params  : Object
}

/*

Interface to JSON RPC replies

*/

interface JsonRpcReply {
  id      : number
  jsonrpc   : string
  method?   : string
  params?   : JsonRpcParams
  result?   : any
  error?    : {code?:number, message?:string}
}

/*

Interface to JSON RPC calls

*/

interface JsonRpcCall {
  request: JsonRpcRequest 
  success_cb?: {(data: Object): void} 
  error_cb?: {(data: Object): void}
  auth_retried?: boolean
}

interface JsonRpcParams {
  callID        : string
  sdp?        : string
  caller_id_number  : string
  caller_id_name    : string
  callee_id_number  : string
  callee_id_name    : string

}

/*

JSON RPC Client

*/

class JsonRpcClient {

  options: JsonRpcClientParams
  private request_id: number = 1
  private socket_: WebSocket = null
  private closed: boolean = false
  private reconnect_timer: ReturnType<typeof setTimeout> = null
  private queue: Array<string> = []
  private callbacks: {[id: number]: JsonRpcCall} = {}
  private eventHandler: {(method:string, params:JsonRpcParams):void}
  private reconnectHandler: {():void}
  private debug: boolean = false

  private initSocket_(){
    this.closed = false
    let socket = new WebSocket(this.options.socketUrl)
    this.socket_ = socket
    socket.onmessage = this.onMessage.bind(this)
    // TODO: Implement auto reconnect attepts
    socket.onclose = () => {
      if(this.socket_ !== socket || this.closed) return
      this.reconnect_timer = setTimeout(() => {
        this.reconnect_timer = null
        if(this.closed) return
        if(this.debug) console.log("WSS reconnect")
        this.initSocket_()
      }, 1000)
    }
    socket.onopen = () => {
      if(this.reconnectHandler) this.reconnectHandler()

      // Send queued requests in the order they were made
      let queue = this.queue
      this.queue = []
      for(let req of queue) socket.send(req)
    }
  }

  private closeSocket_(){
    this.closed = true
    if(this.reconnect_timer) {
      clearTimeout(this.reconnect_timer)
      this.reconnect_timer = null
    }
    if(this.socket_) {
      let socket = this.socket_
      this.socket_ = null
      socket.onclose = () => {
        if(this.debug) console.log("WebSocket is closed now.")
      }
      socket.close()
    }
  }

  private get socket(): WebSocket {

    if(!this.socket_) {
      this.initSocket_()
    }
    return this.socket_

  }

  constructor(options: JsonRpcClientParams, debug?: boolean) {
    this.debug = debug
    this.options = Object.assign({
    }, options)
  }

  private onMessage(msg:MessageEvent){
    // Check if this is JSON RPC

    let response: JsonRpcReply
    try{
      response = JSON.parse(msg.data)
    } catch(error) {
      // Got something else, just ignore in case
      return
    }

    if(this.debug) console.log(response)

    if(!response || typeof response !== 'object' || response.jsonrpc !== '2.0') return

    if ('method' in response){
      if(this.eventHandler) this.eventHandler(response.method, response.params)
      return
    }

    let pending = this.callbacks[response.id]
    if(!pending) return
    delete this.callbacks[response.id]

    if ('result' in response) {
      // We've just got response
      if(pending.success_cb) pending.success_cb(Object.assign({}, response.result))
    } else if('error' in response) {
      let error = Object.assign({}, response.error)

      if(response.error && response.error.code == -32000 && !pending.auth_retried
        && this.options.login && this.options.passwd) {
        // Auth is needed: log in and re-send the failed request once
        this.call('login', {
            login: this.options.login,
            passwd: this.options.passwd,
            loginParams: this.options.loginParams,
            userVariables: this.options.userVariables
          },
          (data) => {
            this.socketCall_({...pending, auth_retried: true})
          },
          (data) => {
            // Auth failed
            if(pending.error_cb) pending.error_cb(error)
          })
      } else if(pending.error_cb) {
        pending.error_cb(error)
      }
    }
  }

  private socketCall_(call: JsonRpcCall) {
    let request = Object.assign({}, call.request, {id: this.request_id++})

    let rawData = JSON.stringify(request)

    this.callbacks[request.id] = {...call, request}

    let socket = this.socket
    if(socket.readyState !== 1) {
      // Socket is not open yet (or is reconnecting), queue message
      this.queue.push(rawData)
      if(this.debug) console.log('Queued', rawData)
    } else {
      socket.send(rawData)
      if(this.debug) console.log('Sent', rawData)
    }
  }

  public setEventHandler(handler: {(method: string, params: JsonRpcParams):void}){
    this.eventHandler = handler
  }

  public setReconnectHandler(handler: {():void}){
    this.reconnectHandler = handler
  }

  public call(method: string, params?: Object, success_cb?: {(data: Object): void}, error_cb?: {(data: Object): void}) {
    // Construct the JSON-RPC 2.0 request.
    let request = {
      jsonrpc : '2.0',
      method  : method,
      params  : Object.assign({}, params),
      id      : 0
    }

    this.socketCall_({request, success_cb, error_cb})
  }

  public close() {
    this.queue = []
    this.callbacks = {}
    this.closeSocket_()
  }
}

export { JsonRpcClient, JsonRpcClientParams }

