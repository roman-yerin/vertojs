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

const cryptoApi: Crypto | undefined =
  (typeof globalThis !== 'undefined' && (globalThis as any).crypto && typeof (globalThis as any).crypto.getRandomValues === 'function')
    ? (globalThis as any).crypto
    : undefined

// RFC 4122 version 4 UUID
function generateGUID(): string {
  let bytes = new Uint8Array(16)
  if (cryptoApi) {
    cryptoApi.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.random() * 256 | 0
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  let hex = Array.from(bytes, b => (b + 0x100).toString(16).slice(1)).join('')
  return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20)
}


interface VertoEventHandler {
  code: {(data: any):void},
  id: string
}

class VertoBase {

  private event_handlers: {[name: string]: Array<VertoEventHandler>} = {}
  public debug: boolean

  constructor(debug?: boolean){
    this.debug = debug
  }

  subscribeEvent(name: string, handler: {(data:any):void}):string{
    let id = generateGUID()
    if(!this.event_handlers[name]) this.event_handlers[name] = []
    this.event_handlers[name].push({id, code: handler})
    return id 
  }

  unsubscribeEvent(name: string, handlerID?: string){
    if(handlerID) {
      if(this.event_handlers[name])
        this.event_handlers[name] = this.event_handlers[name].filter(v => v.id != handlerID)
    } else {
      this.event_handlers[name] = []
    }
  }

  dispatchEvent(name: string, data?: any){
    if(this.debug) console.log('Dispatch', name, data)
    if(!this.event_handlers[name]) return
    // Copy the list: a handler may unsubscribe itself while we iterate
    for(let h of this.event_handlers[name].slice()){
      h.code(data)
    }
  }

}

export { VertoBase, generateGUID }
