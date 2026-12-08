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

import { VertoBase } from './base'

enum CallDirection {
  Incoming,
  Outgoing
}

enum CallState {
  None,
  Schedulled,
  MessageSent,
}

/*

Verto RTC is an interface to WebRTC

*/

class VertoRtc extends VertoBase{
  private pc      : RTCPeerConnection
  private state     : CallState = CallState.None
  private presdp    : string
  private direction : CallDirection = CallDirection.Incoming
  private ice_timer : ReturnType<typeof setTimeout> = null
  private ice_timeout : number

  constructor(conf: RTCConfiguration, direction?: CallDirection, ice_timeout?: number, debug?: boolean) {
    super(debug)
    this.ice_timeout = (ice_timeout?ice_timeout:3000)
    // Do not modify the configuration object we were given
    conf = Object.assign({}, conf)
    if(!('iceCandidatePoolSize' in conf)) conf.iceCandidatePoolSize = 1
    this.pc = new RTCPeerConnection(conf)
    this.pc.ontrack = this.onTrack.bind(this)
    this.pc.onnegotiationneeded = this.onNegotiation.bind(this)
    this.pc.onicegatheringstatechange = this.onIceGatheringStateChange.bind(this)
    if(typeof direction!== 'undefined') this.direction = direction
  }

  private onTrack(event: RTCTrackEvent) {
    this.dispatchEvent('track',event.track)
  }

  private onIceGatheringStateChange(event: Event){
    if(this.pc.iceGatheringState == 'complete' && this.state == CallState.Schedulled) {
      this.sendDescription()
    }
  }

  private iceTimerTriggered() {
    this.ice_timer = null
    if(this.debug) console.log(this.pc)
    if(this.state != CallState.Schedulled) return // The call is not in schedulled state, do nothing
    this.sendDescription()
  }

  // Local description is set: send it as soon as ICE gathering completes or the timeout expires
  private scheduleDescription() {
    if(this.state != CallState.None) return
    this.state = CallState.Schedulled
    if(this.pc.iceGatheringState == 'complete') {
      this.sendDescription()
    } else {
      this.ice_timer = setTimeout(this.iceTimerTriggered.bind(this), this.ice_timeout)
    }
  }

  private sendDescription() {
    if(this.state == CallState.MessageSent) return // Offer or answer is already sent
    this.state = CallState.MessageSent
    if(this.ice_timer) {
      clearTimeout(this.ice_timer)
      this.ice_timer = null
    }
    if(this.direction == CallDirection.Outgoing)
      this.dispatchEvent('send-offer',this.pc.localDescription)
    else
      this.dispatchEvent('send-answer',this.pc.localDescription)
  }

  private onNegotiation() {
    // Only the calling side creates an offer, the called side answers the remote one
    if(this.direction != CallDirection.Outgoing || this.state != CallState.None) return
    this.pc
    .createOffer()
    .then(offer => this.pc.setLocalDescription(offer))
    .then(() => this.scheduleDescription())
    .catch(error => {
      if(this.debug) console.log('create offer error', error)
      this.dispatchEvent('error', error)
    })
  }

  getStats() {
    return this.pc ? this.pc.getStats() : Promise.reject(new Error('Peer connection is closed'))
  }

  onMedia(sdp: string) {
    if(!this.pc || this.pc.signalingState != 'have-local-offer') return // Remote answer is already applied
    this.pc.setRemoteDescription(new RTCSessionDescription({type: 'answer', sdp}))
    .then(() => {
      if(this.debug) console.log('got remote media')
    })
    .catch(error => {
      if(this.debug) console.log('remote media error', error)
      this.dispatchEvent('error', error)
    })
  }

  preSdp(sdp: string){
    this.presdp = sdp
  }

  addTrack(track: MediaStreamTrack) {
    this.pc.addTrack(track)
  }

  answer(tracks: Array<MediaStreamTrack>) {
    for(let t of tracks) this.pc.addTrack(t)
    this.pc.setRemoteDescription(new RTCSessionDescription({type: 'offer', sdp: this.presdp}))
    .then(() => this.pc.createAnswer())
    .then(description => this.pc.setLocalDescription(description))
    .then(() => this.scheduleDescription())
    .catch(error => {
      if(this.debug) console.log('answer error', error)
      this.dispatchEvent('error', error)
    })
  }

  close() {
    if(this.ice_timer) {
      clearTimeout(this.ice_timer)
      this.ice_timer = null
    }
    this.state = CallState.MessageSent
    if(this.pc) {
      this.pc.close()
      this.pc = null
    }
  }

}

export { VertoRtc, CallDirection }
