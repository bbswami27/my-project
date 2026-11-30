// GitPit - Real WebRTC Audio & Video Calling Manager
// Features: Real peer-to-peer WebRTC streaming, STUN configuration, Socket.IO signaling,
// Camera flip, Mic mute, Speaker mute, Screen share, and clean track lifecycle management.

class CallManager {
  constructor() {
    this.callLogs = [];
    this.activeCall = null;
    this.pendingIncomingCall = null;
    this.pendingHangup = null;
    this.peerConnection = null;
    this.localStream = null;
    this.screenStream = null;
    this.isScreenSharing = false;
    this.callDurationTimer = null;
    this.callSeconds = 0;
    this.audioContext = null;
    this.ringtoneOsc1 = null;
    this.ringtoneOsc2 = null;
    this.ringtoneInterval = null;

    this.isMicMuted = false;
    this.isSpeakerMuted = false;
    this.isCameraOff = false;
    this.isSilent = false;
    this.currentFacingMode = 'user';
    this.groupParticipants = [];
    this.iceCandidatesQueue = [];
    this.iceRecoveryTimer = null;
    this.iceRecoveryAttempts = 0;
    this.connectionLossTimer = null;

    this.rtcConfig = {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' },
        { urls: 'stun:stun3.l.google.com:19302' },
        { urls: 'stun:stun4.l.google.com:19302' }
      ]
    };

    this.init();
  }

  init() {
    const saved = localStorage.getItem('chatterpatter_calls') || localStorage.getItem('gitpit_calls');
    if (saved) {
      try {
        this.callLogs = JSON.parse(saved);
      } catch (e) {
        this.callLogs = [...(window.MOCK_DATA?.initialCalls || [])];
      }
    } else {
      this.callLogs = [...(window.MOCK_DATA?.initialCalls || [])];
    }

    this.bindEvents();
    this.renderCallsTab();
    // Keep local history while fetching account-scoped durable history.
    this.refreshServerCalls();
    window.addEventListener('focus', () => this.refreshServerCalls());
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.refreshServerCalls();
    });
  }

  bindEvents() {
    // End Call Button
    const endBtn = document.getElementById('btn-end-call');
    if (endBtn) {
      endBtn.addEventListener('click', () => this.endCall());
    }

    // Mute Microphone (Outgoing Audio)
    const micBtn = document.getElementById('btn-call-mute');
    if (micBtn) {
      micBtn.addEventListener('click', () => this.toggleMicMute());
    }

    // Mute Speaker (Incoming Audio)
    const speakerBtn = document.getElementById('btn-call-speaker-mute');
    if (speakerBtn) {
      speakerBtn.addEventListener('click', () => this.toggleSpeakerMute());
    }

    // Toggle Camera ON / OFF
    const cameraBtn = document.getElementById('btn-call-camera');
    if (cameraBtn) {
      cameraBtn.addEventListener('click', () => this.toggleCamera());
    }

    // Toggle Screen Share
    const screenshareBtn = document.getElementById('btn-call-screenshare');
    if (screenshareBtn) {
      screenshareBtn.addEventListener('click', () => this.toggleScreenShare());
    }

    // Flip Front/Back Camera
    const flipBtn = document.getElementById('btn-call-flip-camera');
    if (flipBtn) {
      flipBtn.addEventListener('click', () => this.flipCamera());
    }

    // Add Participant to Call
    const addParticipantBtn = document.getElementById('btn-call-add-participant');
    if (addParticipantBtn) {
      addParticipantBtn.addEventListener('click', () => this.openAddParticipantModal());
    }

    // Silent Ringtone Button
    const silentBtn = document.getElementById('btn-call-silent');
    if (silentBtn) {
      silentBtn.addEventListener('click', () => this.toggleSilent());
    }

    // Close Add Participant Modal
    const closeAddModal = document.getElementById('btn-close-add-participant');
    if (closeAddModal) {
      closeAddModal.addEventListener('click', () => {
        const modal = document.getElementById('add-participant-modal');
        if (modal) modal.classList.remove('active');
      });
    }

    // Incoming Call Accept/Decline Handlers
    const btnAcceptVideo = document.getElementById('btn-incoming-accept-video');
    const btnAcceptAudio = document.getElementById('btn-incoming-accept-audio');
    const btnDecline = document.getElementById('btn-incoming-decline');

    if (btnAcceptVideo) {
      btnAcceptVideo.addEventListener('click', () => this.answerIncomingCall('video'));
    }

    if (btnAcceptAudio) {
      btnAcceptAudio.addEventListener('click', () => this.answerIncomingCall('audio'));
    }

    if (btnDecline) {
      btnDecline.addEventListener('click', () => this.declineIncomingCall());
    }
  }

  // ==========================================
  // INCOMING CALL PROMPT & ANSWERING
  // ==========================================
  showIncomingCallPrompt(callerDisplayName, callerAvatar, callType = 'audio', callerId = null, callerSocketId = null, signalData = null, callerPhone = '', callId = null) {
    // Check Privacy Settings (Always allow demo users and registered contacts)
    const videoPrivacy = localStorage.getItem('gitpit_video_call_privacy') || 'everyone';
    const isDemoCaller = ['user_9811122334', 'user_9822233445', 'user_9833344556', 'user_9844455667'].includes(callerId);

    if (callType === 'video' && videoPrivacy === 'nobody' && !isDemoCaller) {
      console.log('Video call rejected by Privacy: nobody');
      this.sendRejectSignal(callerSocketId, callerId, callerPhone);
      return;
    }

    this.pendingIncomingCall = {
      name: callerDisplayName,
      avatar: callerAvatar || 'assets/logo-icon.svg',
      type: callType,
      contactId: callerId,
      callerPhone: callerPhone,
      callerSocketId: callerSocketId,
      signalData: signalData,
      callId: callId
    };
    this.iceCandidatesQueue = [];

    // Populate Incoming Dialog UI
    const promptAvatar = document.getElementById('incoming-call-avatar');
    const promptName = document.getElementById('incoming-caller-name');
    const promptDesc = document.getElementById('incoming-call-subtitle');

    if (promptAvatar) promptAvatar.src = callerAvatar || 'assets/logo-icon.svg';
    if (promptName) promptName.textContent = callerDisplayName;
    if (promptDesc) {
      promptDesc.textContent = `Incoming ${callType === 'video' ? '📹 Video' : '📞 Audio'} Call from ${callerDisplayName}`;
    }

    // Foreground In-App Notification Banner
    if (window.ChatterApp && window.ChatterApp.showInAppBanner) {
      window.ChatterApp.showInAppBanner(
        `Incoming ${callType === 'video' ? '📹 Video' : '📞 Audio'} Call`,
        `${callerDisplayName} is calling you...`,
        callerAvatar,
        () => {
          const prompt = document.getElementById('incoming-call-modal');
          if (prompt) prompt.classList.add('active');
        }
      );
    }

    // System Notification
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(`Incoming ${callType.toUpperCase()} Call`, {
          body: `${callerDisplayName} is calling you on GitPit...`,
          icon: callerAvatar || 'assets/logo-icon.svg'
        });
      }
    } catch (notifErr) {}

    // Vibrate device
    try {
      if ('vibrate' in navigator) {
        navigator.vibrate([400, 200, 400, 200, 800]);
      }
    } catch(vibErr) {}

    const promptModal = document.getElementById('incoming-call-prompt-modal');
    if (promptModal) promptModal.classList.add('active');

    this.startRingtone(true);
  }

  async answerIncomingCall(acceptedType = 'audio') {
    if (!this.pendingIncomingCall) return;
    const { name, avatar, contactId, callerSocketId, signalData, callerPhone, callId } = this.pendingIncomingCall;
    this.stopRingtone();

    const promptModal = document.getElementById('incoming-call-prompt-modal');
    if (promptModal) promptModal.classList.remove('active');

    this.activeCall = {
      name,
      avatar: avatar || 'assets/logo-icon.svg',
      type: acceptedType,
      contactId,
      callerPhone,
      callerSocketId,
      callId,
      direction: 'incoming',
      status: 'connecting'
    };
    this.groupParticipants = [{ name, avatar: avatar || 'assets/logo-icon.svg' }];
    this.isCameraOff = (acceptedType !== 'video');
    this.isMicMuted = false;
    this.isSpeakerMuted = false;
    this.isSilent = false;
    this.callSeconds = 0;

    const modal = document.getElementById('call-overlay-modal');
    if (modal) modal.classList.add('active');

    document.getElementById('call-caller-name').textContent = name;
    document.getElementById('call-big-avatar').src = avatar || 'assets/logo-icon.svg';
    document.getElementById('call-status-badge').textContent = 'Connecting...';

    const videoContainer = document.getElementById('call-video-container');
    const avatarContainer = document.getElementById('call-avatar-container');
    const flipBtn = document.getElementById('btn-call-flip-camera');

    if (acceptedType === 'video') {
      if (videoContainer) videoContainer.style.display = 'block';
      if (avatarContainer) avatarContainer.style.display = 'none';
      if (flipBtn) flipBtn.style.display = 'flex';
      const remoteImg = document.getElementById('remote-caller-video-avatar');
      if (remoteImg) remoteImg.src = avatar || 'assets/logo-icon.svg';
    } else {
      if (videoContainer) videoContainer.style.display = 'none';
      if (avatarContainer) avatarContainer.style.display = 'flex';
      if (flipBtn) flipBtn.style.display = 'none';
    }

    try {
      // 1. Get Local Media Stream
      await this.initLocalStream(acceptedType === 'video');

      // 2. Create WebRTC PeerConnection
      await this.refreshIceServers();
      this.createPeerConnection(callerSocketId, contactId, callerPhone);

      // 3. Set Remote Offer Description
      if (signalData) {
        await this.peerConnection.setRemoteDescription(new RTCSessionDescription(signalData));
        await this.drainIceCandidatesQueue();
      }

      // 4. Create and Set Local Answer Description
      const answer = await this.peerConnection.createAnswer();
      await this.peerConnection.setLocalDescription(answer);

      // 5. Send Answer via Socket.IO
      const currentUser = window.AuthManager ? window.AuthManager.currentUser : null;
      this.emitSocketEvent('call-accepted', {
        callId: this.activeCall?.callId || undefined,
        to: callerSocketId,
        callerId: contactId,
        callerPhone: callerPhone,
        signal: answer,
        recipientId: currentUser ? currentUser.id : 'user_me',
        recipientPhone: currentUser ? currentUser.phone : '',
        recipientName: currentUser ? currentUser.name : 'Recipient',
        recipientAvatar: currentUser ? currentUser.avatar : 'assets/logo-icon.svg',
        callType: acceptedType,
        timestamp: Date.now()
      });

      this.activeCall.status = 'connected';
      document.getElementById('call-status-badge').textContent = '00:00';
      this.startCallDurationTimer();

    } catch (err) {
      console.error('Error answering call with WebRTC:', err);
      alert('Could not establish WebRTC connection. Please check camera/mic permissions.');
      this.endCall();
    }

    this.pendingIncomingCall = null;
  }

  declineIncomingCall() {
    if (!this.pendingIncomingCall) return;
    const { contactId, callerSocketId, callerPhone, callId } = this.pendingIncomingCall;
    this.stopRingtone();

    const promptModal = document.getElementById('incoming-call-prompt-modal');
    if (promptModal) promptModal.classList.remove('active');

    this.sendRejectSignal(callerSocketId, contactId, callerPhone, callId);
    this.pendingIncomingCall = null;
  }

  sendRejectSignal(callerSocketId, contactId, callerPhone, callId = null) {
    const currentUser = window.AuthManager ? window.AuthManager.currentUser : null;
    this.emitSocketEvent('call-rejected', {
      callId: callId || this.pendingIncomingCall?.callId || undefined,
      to: callerSocketId,
      callerId: contactId,
      callerPhone: callerPhone,
      recipientId: currentUser ? currentUser.id : 'user_me',
      recipientPhone: currentUser ? currentUser.phone : '',
      timestamp: Date.now()
    });
  }

  // ==========================================
  // OUTGOING CALL INITIATION
  // ==========================================
  async startCall(name, avatar, type = 'audio', contactId = null) {
    if (this.activeCall) {
      alert('Another call is already in progress.');
      return;
    }

    this.activeCall = {
      name,
      avatar: avatar || 'assets/logo-icon.svg',
      type,
      callId: null,
      contactId,
      direction: 'outgoing',
      status: 'ringing'
    };
    this.groupParticipants = [{ name, avatar: avatar || 'assets/logo-icon.svg' }];
    this.isCameraOff = (type !== 'video');
    this.isMicMuted = false;
    this.isSpeakerMuted = false;
    this.isSilent = false;
    this.callSeconds = 0;
    this.iceCandidatesQueue = [];

    const modal = document.getElementById('call-overlay-modal');
    if (modal) modal.classList.add('active');

    document.getElementById('call-caller-name').textContent = name;
    document.getElementById('call-big-avatar').src = avatar || 'assets/logo-icon.svg';
    document.getElementById('call-status-badge').textContent = 'Ringing... 🔔';

    const videoContainer = document.getElementById('call-video-container');
    const avatarContainer = document.getElementById('call-avatar-container');
    const flipBtn = document.getElementById('btn-call-flip-camera');

    if (type === 'video') {
      if (videoContainer) videoContainer.style.display = 'block';
      if (avatarContainer) avatarContainer.style.display = 'none';
      if (flipBtn) flipBtn.style.display = 'flex';
      const remoteImg = document.getElementById('remote-caller-video-avatar');
      if (remoteImg) remoteImg.src = avatar || 'assets/logo-icon.svg';
    } else {
      if (videoContainer) videoContainer.style.display = 'none';
      if (avatarContainer) avatarContainer.style.display = 'flex';
      if (flipBtn) flipBtn.style.display = 'none';
    }

    this.playRingtone(false);

    try {
      // 1. Get Local Media Stream
      await this.initLocalStream(type === 'video');

      // 2. Find target phone & info
      const currentUser = window.AuthManager ? window.AuthManager.currentUser : null;
      const targetChat = window.ChatEngine ? window.ChatEngine.chats.find(c => c.id === contactId) : null;
      const recipientPhone = targetChat ? targetChat.phone : '';

      // 3. Create WebRTC PeerConnection
      await this.refreshIceServers();
      this.createPeerConnection(null, contactId, recipientPhone);

      // 4. Create and Set Local Offer
      const offer = await this.peerConnection.createOffer();
      await this.peerConnection.setLocalDescription(offer);

      // 5. Emit call-user / call_user signaling event
      this.emitSocketEvent('call-user', {
        callerId: currentUser ? currentUser.id : 'user_me',
        callerName: currentUser ? currentUser.name : 'User',
        callerAvatar: currentUser ? currentUser.avatar : 'assets/logo-icon.svg',
        callerPhone: currentUser ? currentUser.phone : '',
        userToCall: contactId,
        recipientId: contactId,
        recipientPhone: recipientPhone,
        signalData: offer,
        callType: type,
        timestamp: Date.now()
      });

      // 45-Second No Answer Timeout
      setTimeout(() => {
        if (this.activeCall && this.activeCall.status === 'ringing') {
          const badge = document.getElementById('call-status-badge');
          if (badge) badge.textContent = 'No Answer 📵';
          setTimeout(() => this.endCall(), 2000);
        }
      }, 45000);

    } catch (err) {
      console.error('Error starting WebRTC call:', err);
      alert('Camera/Microphone access error. Please allow permissions.');
      this.endCall();
    }
  }

  // ==========================================
  // WEBRTC PEER CONNECTION & SIGNALING
  // ==========================================
  async refreshIceServers() {
    const token=localStorage.getItem('gitpit_auth_token')||localStorage.getItem('chatterpatter_token');
    try { const r=await fetch(`${window.API_BASE}/api/webrtc/ice-servers`,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(5000)}); if(r.ok){const d=await r.json();if(Array.isArray(d.iceServers))this.rtcConfig.iceServers=d.iceServers;} } catch(e) { console.warn('ICE configuration unavailable'); }
  }
  createPeerConnection(targetSocketId = null, targetUserId = null, targetPhone = '') {
    if (this.iceRecoveryTimer) clearTimeout(this.iceRecoveryTimer);
    this.iceRecoveryTimer = null;
    this.iceRecoveryAttempts = 0;
    if (this.connectionLossTimer) clearTimeout(this.connectionLossTimer);
    this.connectionLossTimer = null;
    if (this.peerConnection) {
      try { this.peerConnection.close(); } catch (e) {}
    }

    this.peerConnection = new RTCPeerConnection(this.rtcConfig);

    // Add local tracks to PeerConnection
    if (this.localStream) {
      this.localStream.getTracks().forEach(track => {
        this.peerConnection.addTrack(track, this.localStream);
      });
    }

    // ICE Candidate Handler
    this.peerConnection.onicecandidate = (event) => {
      if (event.candidate) {
        this.emitSocketEvent('ice-candidate', {
          callId: this.activeCall?.callId || this.pendingIncomingCall?.callId || undefined,
          candidate: event.candidate,
          to: targetSocketId,
          targetUserId: targetUserId,
          targetPhone: targetPhone
        });
      }
    };

    // Remote Stream Handler
    this.peerConnection.ontrack = (event) => {
      console.log('⚡ WebRTC Remote track received:', event.track.kind);
      const remoteStream = event.streams[0] || new MediaStream([event.track]);

      const remoteVideo = document.getElementById('remote-video-feed');
      const remoteAudio = document.getElementById('remote-audio-feed');
      const remoteBox = document.getElementById('remote-caller-box');

      if (remoteVideo) {
        remoteVideo.srcObject = remoteStream;
        remoteVideo.style.display = 'block';
      }
      if (remoteAudio) {
        remoteAudio.srcObject = remoteStream;
      }
      if (remoteBox) {
        remoteBox.style.display = 'none';
      }
    };

    // Connection State Monitor: keep callbacks bound to their original connection.
    const monitoredPc = this.peerConnection;
    monitoredPc.onconnectionstatechange = () => {
      if (this.peerConnection !== monitoredPc || !this.activeCall) return;
      const state = monitoredPc.connectionState;
      console.log('[CALL] WebRTC connection state:', state);

      if (state === 'connected') {
        if (this.iceRecoveryTimer) clearTimeout(this.iceRecoveryTimer);
        if (this.connectionLossTimer) clearTimeout(this.connectionLossTimer);
        this.iceRecoveryTimer = null;
        this.connectionLossTimer = null;
        this.iceRecoveryAttempts = 0;
        this.activeCall.status = 'connected';
        this.stopRingtone();
        const badge = document.getElementById('call-status-badge');
        if (badge && (badge.textContent.includes('Ringing') || badge.textContent.includes('Connecting') || badge.textContent.includes('interrupted'))) {
          badge.textContent = '00:00';
          this.startCallDurationTimer();
        }
        return;
      }

      if (state === 'closed') {
        // Only a currently active peer connection may terminate its call.
        console.info('[CALL] Current peer connection closed; ending call UI');
        this.endCall(true);
        return;
      }

      if (state !== 'disconnected' && state !== 'failed') return;
      console.warn('[CALL] Peer connection interrupted:', state);
      const currentCall = this.activeCall;

      // Allow brief network handovers; do not leave a dead call UI indefinitely.
      if (!this.connectionLossTimer) {
        this.connectionLossTimer = setTimeout(() => {
          this.connectionLossTimer = null;
          if (this.peerConnection !== monitoredPc || this.activeCall !== currentCall) return;
          if (monitoredPc.connectionState === 'connected') return;
          console.warn('[CALL] Connection did not recover; closing call UI');
          this.endCall();
        }, 15000);
      }

      if (!this.iceRecoveryTimer) {
        this.iceRecoveryTimer = setTimeout(() => {
          this.iceRecoveryTimer = null;
          if (this.peerConnection !== monitoredPc || this.activeCall !== currentCall || monitoredPc.signalingState === 'closed') return;
          if (monitoredPc.connectionState === 'connected') return;
          // ICE restart requires renegotiation, which this app does not yet implement.
          const badge = document.getElementById('call-status-badge');
          if (badge) badge.textContent = 'Connection interrupted';
        }, 4000);
      }
    };
  }


async handleCallAccepted(data) {
  if (!this.activeCall || !this.peerConnection) return;
  if (data?.callId && this.activeCall.callId && String(data.callId) !== String(this.activeCall.callId)) return;
  if (data?.callId && !this.activeCall.callId) this.activeCall.callId = data.callId;
  if (this.activeCall.direction !== 'outgoing') return;
  if (!data?.signal || data.signal.type !== 'answer') return;

  const pc = this.peerConnection;

  if (this._applyingCallAnswer ||
      pc.signalingState !== 'have-local-offer') {
    console.info('[CALL] Duplicate or late answer ignored');
    return;
  }

  this._applyingCallAnswer = true;

  try {
    await pc.setRemoteDescription(
      new RTCSessionDescription(data.signal)
    );

    if (this.peerConnection !== pc || !this.activeCall) return;

    await this.drainIceCandidatesQueue();

    this.stopRingtone();
    this.activeCall.status = 'connected';

    const badge = document.getElementById('call-status-badge');
    if (badge) badge.textContent = '00:00';

    this.startCallDurationTimer();
  } catch (err) {
    console.error('[CALL] Answer processing error:', err);
  } finally {
    this._applyingCallAnswer = false;
  }
}


async handleIceCandidate(data) {
  if (!data || !data.candidate) return;
  const current = this.activeCall || this.pendingIncomingCall;
  if (!current) return;
  if (data.callId && current.callId && String(data.callId) !== String(current.callId)) return;

  const candidate = new RTCIceCandidate(data.candidate);

  if (this.peerConnection?.remoteDescription?.type) {
    try {
      await this.peerConnection.addIceCandidate(candidate);
    } catch (err) {
      console.warn('Error adding ICE candidate:', err);
    }
  } else {
    this.iceCandidatesQueue.push(candidate);
  }
}

async drainIceCandidatesQueue() {
  while (this.iceCandidatesQueue.length > 0) {
    const candidate = this.iceCandidatesQueue.shift();
    try {
      if (this.peerConnection) {
        await this.peerConnection.addIceCandidate(candidate);
      }
    } catch (err) {
      console.warn('Error draining ICE candidate:', err);
    }
  }
}

handleCallRejected(data) {
  if (data?.callId && this.activeCall?.callId && String(data.callId) !== String(this.activeCall.callId)) return;
  console.log('Call rejected by peer');
  this.stopRingtone();

  if (this.activeCall) {
    const badge = document.getElementById('call-status-badge');
    if (badge) badge.textContent = 'Call Declined';
    const rejectedCall = this.activeCall;
    setTimeout(() => { if (this.activeCall === rejectedCall) this.endCall(true); }, 1200);
  }
}

handleCallStarted(data) {
  if (!data?.callId || !this.activeCall || this.activeCall.direction !== 'outgoing') return;
  if (this.activeCall.callId && String(this.activeCall.callId) !== String(data.callId)) return;
  if (data.recipientId && this.activeCall.contactId &&
      String(data.recipientId) !== String(this.activeCall.contactId)) return;
  this.activeCall.callId = data.callId;
}

dismissIncomingCall() {
  this.stopRingtone();
  this.pendingIncomingCall = null;
  const prompt = document.getElementById('incoming-call-prompt-modal');
  if (prompt) prompt.classList.remove('active');
}

// Retry only a known session's hangup, briefly, after reconnect. Never replay ID-less hangups.
queueHangup(callId) {
  if (!callId) return;
  this.pendingHangup = {callId, expiresAt: Date.now() + 30000};
  const socket = window.ChatterApp?.socket;
  if (!socket) return;
  if (!this._hangupReconnectHandler) {
    this._hangupReconnectHandler = () => {
      const pending = this.pendingHangup;
      this.pendingHangup = null;
      if (pending && Date.now() < pending.expiresAt) {
        socket.emit('end-call', {callId: pending.callId, timestamp: Date.now()});
      }
    };
    socket.on('connect', this._hangupReconnectHandler);
  }
}

emitSocketEvent(eventName, payload) {
  const socket = window.ChatterApp?.socket;

  if (socket?.connected) {
    socket.emit(eventName, payload);
  } else {
    console.warn('[CALL] Socket disconnected:', eventName);
  }
}


  // ==========================================
  // LOCAL MEDIA CAPTURE & CONTROLS
  // ==========================================
  async initLocalStream(includeVideo = false) {
    // Prompt for Android media permissions only when the user starts/answers a call.
    const nativePermission = window.Capacitor?.Plugins?.CallPermissions;
    if(nativePermission?.requestMediaPermissions) {
      await nativePermission.requestMediaPermissions({video:!!includeVideo});
    }
    this.stopLocalStream();

    let stream = null;

    if (includeVideo) {
      // Tier 1: Try high-def with preferred facing mode
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: { facingMode: this.currentFacingMode, width: { ideal: 1280 }, height: { ideal: 720 } }
        });
      } catch (e1) {
        console.warn('[CAMERA] HD constraint failed, trying basic video:', e1.message);
        // Tier 2: Try basic video constraints (works universally across laptops & webcams)
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
        } catch (e2) {
          console.warn('[CAMERA] Basic video failed, falling back to audio only:', e2.message);
          // Tier 3: Audio only
          stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          includeVideo = false;
        }
      }
    } else {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    }

    this.localStream = stream;
    this.isCameraOff = !includeVideo;

    const localVideo = document.getElementById('local-video-feed');
    const localPip = document.getElementById('local-video-pip-wrapper');
    const cameraOffOverlay = document.getElementById('camera-off-overlay');
    const localFallback = document.getElementById('local-video-fallback');

    if (localVideo) {
      localVideo.srcObject = this.localStream;
      localVideo.muted = true;
      localVideo.setAttribute('playsinline', 'true');
      localVideo.setAttribute('autoplay', 'true');
      localVideo.play().catch(e => console.warn('localVideo play notice:', e));
    }
    if (localPip) {
      localPip.style.display = includeVideo ? 'block' : 'none';
    }
    if (cameraOffOverlay) {
      cameraOffOverlay.classList.toggle('active', !includeVideo);
    }
    if (localFallback) {
      localFallback.style.display = includeVideo ? 'none' : 'flex';
    }

    return this.localStream;
  }

  stopLocalStream() {
    if (this.localStream) {
      this.localStream.getTracks().forEach(track => {
        try { track.stop(); } catch (e) {}
      });
      this.localStream = null;
    }
    if (this.screenStream) {
      this.screenStream.getTracks().forEach(track => {
        try { track.stop(); } catch (e) {}
      });
      this.screenStream = null;
    }
    const localVideo = document.getElementById('local-video-feed');
    if (localVideo) localVideo.srcObject = null;
    const remoteVideo = document.getElementById('remote-video-feed');
    if (remoteVideo) remoteVideo.srcObject = null;
    const remoteAudio = document.getElementById('remote-audio-feed');
    if (remoteAudio) remoteAudio.srcObject = null;
  }

  // Mute / Unmute Microphone
  toggleMicMute() {
    this.isMicMuted = !this.isMicMuted;
    if (this.localStream) {
      this.localStream.getAudioTracks().forEach(track => {
        track.enabled = !this.isMicMuted;
      });
    }
    const btn = document.getElementById('btn-call-mute');
    if (btn) {
      btn.classList.toggle('active-state', this.isMicMuted);
      btn.textContent = this.isMicMuted ? '🔇' : '🎤';
      btn.title = this.isMicMuted ? 'Unmute Microphone' : 'Mute Microphone';
    }
  }

  // Mute / Unmute Speaker
  toggleSpeakerMute() {
    this.isSpeakerMuted = !this.isSpeakerMuted;
    const remoteAudio = document.getElementById('remote-audio-feed');
    if (remoteAudio) {
      remoteAudio.muted = this.isSpeakerMuted;
    }
    const btn = document.getElementById('btn-call-speaker-mute');
    if (btn) {
      btn.classList.toggle('active-state', this.isSpeakerMuted);
      btn.textContent = this.isSpeakerMuted ? '🔈' : '🔊';
      btn.title = this.isSpeakerMuted ? 'Unmute Speaker' : 'Mute Speaker';
    }
  }

  // Toggle Camera On / Off
  async toggleCamera() {
    this.isCameraOff = !this.isCameraOff;
    const cameraOffOverlay = document.getElementById('camera-off-overlay');

    if (this.localStream && this.localStream.getVideoTracks().length > 0) {
      this.localStream.getVideoTracks().forEach(track => {
        track.enabled = !this.isCameraOff;
      });
    } else if (!this.isCameraOff && this.peerConnection) {
      // Add video track dynamically if starting from audio-only
      try {
        const videoStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: this.currentFacingMode } });
        const videoTrack = videoStream.getVideoTracks()[0];
        if (this.localStream) {
          this.localStream.addTrack(videoTrack);
        }
        const localVideo = document.getElementById('local-video-feed');
        if (localVideo) localVideo.srcObject = this.localStream;
        this.peerConnection.addTrack(videoTrack, this.localStream);
      } catch (e) {
        console.warn('Could not add video track dynamically:', e);
      }
    }

    if (cameraOffOverlay) {
      cameraOffOverlay.classList.toggle('active', this.isCameraOff);
    }
    const btn = document.getElementById('btn-call-camera');
    if (btn) {
      btn.classList.toggle('active-state', this.isCameraOff);
      btn.textContent = this.isCameraOff ? '📷🚫' : '📹';
    }
  }

  // Flip Camera (Front <-> Back)
  async flipCamera() {
    this.currentFacingMode = (this.currentFacingMode === 'user') ? 'environment' : 'user';
    try {
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: this.currentFacingMode }
      });
      const newVideoTrack = newStream.getVideoTracks()[0];

      if (this.peerConnection) {
        const senders = this.peerConnection.getSenders();
        const videoSender = senders.find(s => s.track && s.track.kind === 'video');
        if (videoSender) {
          videoSender.replaceTrack(newVideoTrack);
        }
      }

      if (this.localStream) {
        const oldTrack = this.localStream.getVideoTracks()[0];
        if (oldTrack) {
          this.localStream.removeTrack(oldTrack);
          oldTrack.stop();
        }
        this.localStream.addTrack(newVideoTrack);
      }

      const localVideo = document.getElementById('local-video-feed');
      if (localVideo) localVideo.srcObject = this.localStream;
    } catch (e) {
      console.warn('Camera flip error:', e);
    }
  }

  // Screen Sharing
  async toggleScreenShare() {
    if (!this.isScreenSharing) {
      try {
        this.screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        const screenTrack = this.screenStream.getVideoTracks()[0];

        if (this.peerConnection) {
          const senders = this.peerConnection.getSenders();
          const videoSender = senders.find(s => s.track && s.track.kind === 'video');
          if (videoSender) {
            videoSender.replaceTrack(screenTrack);
          }
        }

        const localVideo = document.getElementById('local-video-feed');
        if (localVideo) localVideo.srcObject = this.screenStream;

        screenTrack.onended = () => this.stopScreenShare();
        this.isScreenSharing = true;

        const btn = document.getElementById('btn-call-screenshare');
        if (btn) btn.classList.add('active-state');
      } catch (err) {
        console.warn('Screen share cancelled or failed:', err);
      }
    } else {
      this.stopScreenShare();
    }
  }

  async stopScreenShare() {
    if (!this.isScreenSharing) return;
    this.isScreenSharing = false;

    if (this.screenStream) {
      this.screenStream.getTracks().forEach(t => t.stop());
      this.screenStream = null;
    }

    // Revert back to local camera track
    if (this.localStream && this.localStream.getVideoTracks().length > 0) {
      const camTrack = this.localStream.getVideoTracks()[0];
      if (this.peerConnection) {
        const senders = this.peerConnection.getSenders();
        const videoSender = senders.find(s => s.track && s.track.kind === 'video');
        if (videoSender) {
          videoSender.replaceTrack(camTrack);
        }
      }
      const localVideo = document.getElementById('local-video-feed');
      if (localVideo) localVideo.srcObject = this.localStream;
    }

    const btn = document.getElementById('btn-call-screenshare');
    if (btn) btn.classList.remove('active-state');
  }

  startCallWithScreenShare(name = 'Screen Share', avatar = 'assets/logo-icon.svg', contactId = null) {
    this.startCall(name, avatar, 'video', contactId).then(() => {
      setTimeout(() => this.toggleScreenShare(), 600);
    });
  }

  // Close a stale call UI when the server no longer has this call session.
  // Also runs after socket reconnect; never deletes call history.
  async reconcileCallSession() {
    const call = this.activeCall;
    if (!call?.callId) return;
    const token = window.AuthManager?.authToken || localStorage.getItem('gitpit_auth_token') || '';
    if (!token) return;
    try {
      const response = await fetch((window.API_BASE || '') + '/api/calls/active', {
        headers: {Authorization:'Bearer ' + token}, cache:'no-store'
      });
      if (!response.ok) return;
      const result = await response.json();
      if (!result?.success || !Array.isArray(result.calls)) return;
      if (this.activeCall === call && !result.calls.some(item => String(item.callId) === String(call.callId))) {
        console.info('[CALL] Server session ended; closing stale call UI', call.callId);
        this.endCall(true);
      }
    } catch (error) {
      console.warn('[CALL] Reconciliation deferred:', error.message);
    }
  }

  // ==========================================
  // CALL TERMINATION & LOGS
  // ==========================================
  endCall(isRemote = false) {
    if (this.connectionLossTimer) clearTimeout(this.connectionLossTimer);
    this.connectionLossTimer = null;
    if (this.iceRecoveryTimer) clearTimeout(this.iceRecoveryTimer);
    this.iceRecoveryTimer = null;
    this.iceRecoveryAttempts = 0;
    this.stopRingtone();
    this.stopCallDurationTimer();
    this.stopLocalStream();

    if (this.peerConnection) {
      try {
        this.peerConnection.close();
      } catch (e) {}
      this.peerConnection = null;
    }

    if (!isRemote && this.activeCall) {
      if (!window.ChatterApp?.socket?.connected) this.queueHangup(this.activeCall.callId);
      this.emitSocketEvent('end-call', {
        callId: this.activeCall.callId || undefined,
        callerId: this.activeCall.contactId,
        timestamp: Date.now()
      });
    }

    if (this.activeCall) {
      const durationFormatted = this.formatDuration(this.callSeconds);
      const isMissed = (this.activeCall.status === 'ringing' || this.callSeconds === 0);

      const logEntry = {
        id: 'call_' + Date.now(),
        contactId: this.activeCall.contactId,
        name: this.activeCall.name,
        avatar: this.activeCall.avatar || 'assets/logo-icon.svg',
        type: this.activeCall.type,
        direction: this.activeCall.direction,
        status: isMissed ? 'missed' : 'completed',
        duration: isMissed ? 'Missed Call' : durationFormatted,
        time: 'Just now',
        timestamp: Date.now()
      };

      this.callLogs.unshift(logEntry);
      this.saveCalls();
      this.renderCallsTab();
      // Preserve the local entry if offline; retry upload on the next refresh.
      this.uploadCallLog(logEntry);
    }

    this.activeCall = null;
    this.pendingIncomingCall = null;
    this.isScreenSharing = false;

    const modal = document.getElementById('call-overlay-modal');
    if (modal) modal.classList.remove('active');

    const promptModal = document.getElementById('incoming-call-prompt-modal');
    if (promptModal) promptModal.classList.remove('active');

    const remoteBox = document.getElementById('remote-caller-box');
    if (remoteBox) remoteBox.style.display = 'flex';
  }

  // ==========================================
  // RINGTONES & AUDIO SYNTHESIS
  // ==========================================
  startRingtone(isIncoming = false) {
    this.playRingtone(isIncoming);
  }

  playRingtone(isIncoming = false) {
    this.stopRingtone();
    if (this.isSilent) return;

    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      this.audioContext = new AudioContextClass();

      if (this.audioContext.state === 'suspended') {
        this.audioContext.resume().catch(() => {});
      }

      const freq1 = isIncoming ? 480 : 440;
      const freq2 = isIncoming ? 620 : 480;

      const playBurst = () => {
        if (!this.audioContext) return;
        try {
          const osc1 = this.audioContext.createOscillator();
          const osc2 = this.audioContext.createOscillator();
          const gain = this.audioContext.createGain();

          osc1.type = 'sine';
          osc2.type = 'sine';
          osc1.frequency.setValueAtTime(freq1, this.audioContext.currentTime);
          osc2.frequency.setValueAtTime(freq2, this.audioContext.currentTime);

          gain.gain.setValueAtTime(0.08, this.audioContext.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, this.audioContext.currentTime + 1.2);

          osc1.connect(gain);
          osc2.connect(gain);
          gain.connect(this.audioContext.destination);

          osc1.start();
          osc2.start();
          osc1.stop(this.audioContext.currentTime + 1.2);
          osc2.stop(this.audioContext.currentTime + 1.2);
        } catch (e) {}
      };

      playBurst();
      this.ringtoneInterval = setInterval(playBurst, 2500);
    } catch (err) {
      console.warn('AudioContext ringtone initialization failed:', err);
    }
  }

  stopRingtone() {
    if (this.ringtoneInterval) {
      clearInterval(this.ringtoneInterval);
      this.ringtoneInterval = null;
    }
    if (this.audioContext) {
      try {
        this.audioContext.close();
      } catch (e) {}
      this.audioContext = null;
    }
  }

  toggleSilent() {
    this.isSilent = !this.isSilent;
    if (this.isSilent) this.stopRingtone();
    const btn = document.getElementById('btn-call-silent');
    if (btn) {
      btn.classList.toggle('active-state', this.isSilent);
      btn.textContent = this.isSilent ? '🔔' : '🔕';
      btn.title = this.isSilent ? 'Unmute Ringtone' : 'Silent Ringtone';
    }
  }

  // ==========================================
  // TIMERS & LOG RENDERING
  // ==========================================
  startCallDurationTimer() {
    this.stopCallDurationTimer();
    this.callSeconds = 0;
    this.callDurationTimer = setInterval(() => {
      this.callSeconds++;
      const formatted = this.formatDuration(this.callSeconds);
      const badge = document.getElementById('call-status-badge');
      if (badge) badge.textContent = formatted;
    }, 1000);
  }

  stopCallDurationTimer() {
    if (this.callDurationTimer) {
      clearInterval(this.callDurationTimer);
      this.callDurationTimer = null;
    }
  }

  formatDuration(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  }

  async uploadCallLog(log) {
    const token = localStorage.getItem('gitpit_auth_token') || localStorage.getItem('chatterpatter_token');
    if (!token || !log?.contactId || !window.API_BASE) return;
    try {
      const response = await fetch(`${window.API_BASE}/api/calls`, {
        method: 'POST', headers: {'Content-Type':'application/json', Authorization:`Bearer ${token}`},
        body: JSON.stringify({...log, receiverId:log.contactId})
      });
      if (response.ok) {
        log.serverSynced = true;
        this.saveCalls();
      } else console.warn('[CALL HISTORY] server rejected log:', response.status);
    } catch (error) { console.warn('[CALL HISTORY] upload deferred:', error.message); }
  }

  async refreshServerCalls() {
    const token = localStorage.getItem('gitpit_auth_token') || localStorage.getItem('chatterpatter_token');
    if (!token || !window.API_BASE || this._callHistoryLoading) return;
    this._callHistoryLoading = true;
    try {
      const response = await fetch(`${window.API_BASE}/api/calls`, {
        headers:{Authorization:`Bearer ${token}`}, cache:'no-store'
      });
      if (!response.ok) return;
      const data = await response.json();
      if (!Array.isArray(data.callLogs)) return;
      const merged = new Map();
      for (const log of [...this.callLogs, ...data.callLogs]) {
        if (log?.id) merged.set(log.id, {...(merged.get(log.id)||{}), ...log});
      }
      this.callLogs = [...merged.values()].sort((a,b) => Number(b.createdAt||b.timestamp||0)-Number(a.createdAt||a.timestamp||0));
      this.saveCalls();
      this.renderCallsTab();
      // Do not upload historical local-only records automatically: their owner
      // cannot be authenticated reliably after account changes.

    } catch (error) { console.warn('[CALL HISTORY] sync unavailable:', error.message); }
    finally { this._callHistoryLoading = false; }
  }

  saveCalls() {
    localStorage.setItem('gitpit_calls', JSON.stringify(this.callLogs));
  }

  renderCallsTab() {
    const listElem = document.getElementById('calls-list-items');
    if (!listElem) return;

    if (this.callLogs.length === 0) {
      listElem.innerHTML = `
        <div style="text-align: center; padding: 40px 20px; color: var(--text-muted);">
          <div style="font-size: 40px; margin-bottom: 8px;">📞</div>
          <p>No recent calls. Start a voice or video call with any contact!</p>
        </div>
      `;
      return;
    }

    listElem.innerHTML = this.callLogs.filter(Boolean).map(log => {
      // Old local entries and PostgreSQL records may have different fields.
      log.name = String(log.name || log.receiverName || log.callerName || 'GitPit Member');
      log.avatar = log.avatar || 'assets/logo-icon.svg';
      log.type = log.type || 'audio';
      log.contactId = log.contactId || '';
      const isVideo = log.type === 'video';
      const isMissed = log.status === 'missed';
      const isOutgoing = log.direction === 'outgoing';

      let displayTime = log.time || 'Recently';
      if (log.timestamp) {
        const d = new Date(log.timestamp);
        const today = new Date();
        const isToday = d.toDateString() === today.toDateString();
        const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        displayTime = isToday ? `Today, ${timeStr}` : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${timeStr}`;
      }

      return `
        <div class="call-item-card">
          <img class="avatar-img" src="${log.avatar || 'assets/logo-icon.svg'}" alt="${log.name}">
          <div class="call-item-meta">
            <div class="call-item-name ${isMissed ? 'call-missed' : ''}">${log.name}</div>
            <div class="call-item-time">
              <span style="font-size: 13px; font-weight: 700; color: ${isOutgoing ? 'var(--brand-blue)' : (isMissed ? 'var(--brand-danger)' : 'var(--brand-green)')};">
                ${isOutgoing ? '↗ Outgoing' : (isMissed ? '↙ Missed' : '↙ Incoming')}
              </span>
              <span>• ${displayTime} ${log.duration ? `(${log.duration})` : ''}</span>
            </div>
          </div>
          <div class="call-item-actions" style="display: flex; gap: 6px; align-items: center;">
            <button class="call-action-icon-btn" title="Direct Chat 💬" style="background: rgba(0, 168, 132, 0.12); color: var(--brand-green); font-size: 15px;" onclick="window.CallManager.openChatFromCall('${log.contactId || ''}', '${log.name.replace(/'/g, "\\'")}', '${log.phone || ''}', '${log.avatar || ''}')">
              💬
            </button>
            <button class="call-action-icon-btn" title="Call Back" onclick="window.CallManager.startCall('${log.name.replace(/'/g, "\\'")}', '${log.avatar}', '${log.type}', '${log.contactId || ''}')">
              ${isVideo ? '📹' : '📞'}
            </button>
            <button class="call-action-icon-btn delete-call-btn" title="Delete Log" onclick="window.CallManager.deleteCallLog('${log.id}')">
              ✕
            </button>
          </div>
        </div>
      `;
    }).join('');
  }

  openChatFromCall(contactId, name, phone, avatar) {
    if (window.ChatterApp) {
      window.ChatterApp.switchTab('chats');
    }
    if (window.ChatEngine) {
      const cleanPhone10 = (phone || contactId || '').replace(/\D/g, '').slice(-10);
      let existingChat = window.ChatEngine.chats.find(c => {
        if (contactId && c.id === contactId) return true;
        const cPhone10 = (c.phone || c.id || '').replace(/\D/g, '').slice(-10);
        if (cleanPhone10 && cPhone10 && cPhone10 === cleanPhone10) return true;
        return false;
      });

      if (existingChat) {
        window.ChatEngine.openChat(existingChat.id);
      } else {
        window.ChatEngine.startChatWithUser(contactId || (`user_${cleanPhone10}`), name, phone, avatar);
      }
    }
  }

  deleteCallLog(callId) {
    this.callLogs = this.callLogs.filter(c => c.id !== callId);
    this.saveCalls();
    this.renderCallsTab();
  }

  openAddParticipantModal() {
    const modal = document.getElementById('add-participant-modal');
    const container = document.getElementById('add-participant-list');
    if (!modal || !container) return;

    const chats = window.ChatEngine ? window.ChatEngine.chats : [];
    container.innerHTML = chats.map(c => `
      <div class="share-contact-item" onclick="window.CallManager.inviteParticipantToCall('${c.name.replace(/'/g, "\\'")}', '${c.avatar}')">
        <img class="avatar-img" src="${c.avatar || 'assets/logo-icon.svg'}" style="width: 36px; height: 36px;">
        <span style="font-weight: 600; font-size: 14px; color: var(--text-primary);">${c.name}</span>
      </div>
    `).join('');

    modal.classList.add('active');
  }

  inviteParticipantToCall(name, avatar) {
    const modal = document.getElementById('add-participant-modal');
    if (modal) modal.classList.remove('active');
    alert(`Call invite sent to ${name} 👥`);
  }
}

// Global Singleton Instance
window.CallManager = new CallManager();
