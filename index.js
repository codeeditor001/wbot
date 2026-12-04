import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  downloadMediaMessage,
  getContentType,
  Browsers,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import sharp from 'sharp';
import ytdl from 'ytdl-core';
import axios from 'axios';
import NodeCache from 'node-cache';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ================== BOT CONFIGURATION ==================
const PHONE_NUMBER = '947267484'; // ඔබේ අතිරික්ත WhatsApp අංකය (+ නොමැතිව)
const BOT_NAME = 'A-DERIC';
const BOT_STATUS = 'Dark Theme | Powerful Bot | Type .menu';
const OWNER_NUMBER = '94`726735484'; // ඔබේ ප්‍රධාන ගිණුම
const PREFIX = '.';
const AVATAR_PATH = './avatar.jpg'; // ඔබ එවූ රූපයේ නම
// =======================================================

const messageStore = new Map();
const groupCache = new NodeCache({ stdTTL: 300, useClones: false });

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState('auth_info');
  const sock = makeWASocket({
    auth: state,
    printQRInTerminal: false,
    browser: Browsers.android('Chrome'),
    cachedGroupMetadata: async (jid) => groupCache.get(jid),
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr && !sock.authState.creds.registered) {
      setTimeout(async () => {
        const code = await sock.requestPairingCode(PHONE_NUMBER);
        console.log(`\n🔑 PAIRING CODE: ${code}\nGo to WhatsApp > Linked Devices > Link with phone number.`);
      }, 3000);
    }

    if (connection === 'open') {
      console.log('✅ A-DERIC Bot Connected Successfully!');
      try {
        await sock.updateProfileName(BOT_NAME);
        await sock.updateProfileStatus(BOT_STATUS);
        if (fs.existsSync(AVATAR_PATH)) {
          await sock.updateProfilePicture(sock.user.id, { url: AVATAR_PATH });
          console.log('✅ Avatar updated successfully!');
        }
      } catch (e) { console.log('Profile update error:', e.message); }
    }

    if (connection === 'close') {
      const shouldReconnect = (lastDisconnect.error instanceof Boom)?.output?.statusCode !== DisconnectReason.loggedOut;
      if (shouldReconnect) startBot();
      else console.log('❌ Logged out. Delete auth_info folder and restart.');
    }
  });

  sock.ev.on('groups.update', async ([event]) => {
    try {
        const metadata = await sock.groupMetadata(event.id);
        groupCache.set(event.id, metadata);
    } catch(e) {}
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    for (const msg of messages) {
      if (!msg.message || msg.key.fromMe) continue;

      const sender = msg.key.remoteJid;
      const senderNumber = sender.split('@')[0];
      const isGroup = sender.endsWith('@g.us');
      const isOwner = senderNumber === OWNER_NUMBER || msg.key.participant?.split('@')[0] === OWNER_NUMBER;
      const text = msg.message.conversation || msg.message.extendedTextMessage?.text || '';

      messageStore.set(msg.key.id, { message: msg.message, sender, timestamp: Date.now() });
      if (messageStore.size > 500) messageStore.delete(messageStore.keys().next().value);

      // --- VIEW ONCE AUTO-SAVER ---
      const msgType = getContentType(msg);
      if (msgType === 'viewOnceMessage' || msgType === 'viewOnceMessageV2' || msgType === 'viewOnceMessageV2Extension') {
        try {
          const innerMsg = msg.message[msgType].message;
          const buffer = await downloadMediaMessage(
            { message: innerMsg, key: msg.key }, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage }
          );
          const caption = innerMsg.imageMessage?.caption || '✅ ViewOnce Media Revealed.';
          if (innerMsg.imageMessage) await sock.sendMessage(sender, { image: buffer, caption });
          else if (innerMsg.videoMessage) await sock.sendMessage(sender, { video: buffer, caption });
        } catch (e) {}
      }

      if (!text.startsWith(PREFIX)) continue;
      const args = text.slice(PREFIX.length).trim().split(/ +/);
      const command = args.shift().toLowerCase();

      // --- DARK THEME MENU ---
      if (command === 'menu' || command === 'help') {
        await sock.sendMessage(sender, {
          text: `╔════════════════════════╗
║ 🌑 *A-DERIC BOT* 🌑
╚════════════════════════╝
┌─── ⚡ *GENERAL* ───┐
│ ▸ .ping
│ ▸ .owner
│ ▸ .uptime
└─────────────────────┘
┌─── 🛡️ *GROUP ADMIN* ───┐
│ ▸ .kick @user
│ ▸ .add <number>
│ ▸ .promote @user
│ ▸ .demote @user
│ ▸ .tagall
│ ▸ .hidetag
│ ▸ .mute / .unmute
│ ▸ .antilink on/off
└─────────────────────────┘
┌─── 🎨 *MEDIA & TOOLS* ───┐
│ ▸ .sticker (Reply to img)
│ ▸ .toimg (Reply to webp)
│ ▸ .vv (Reply to ViewOnce)
│ ▸ .play <song>
│ ▸ .ytv <url>
│ ▸ .blur (Reply to img)
└─────────────────────────┘
┌─── 🤖 *AI & UTILITY* ───┐
│ ▸ .ai <prompt>
│ ▸ .weather <city>
│ ▸ .tr <lang> <text>
│ ▸ .joke
└─────────────────────────┘
╔════════════════════════╗
║ 🖤 _Powering your WhatsApp_ 🖤
╚════════════════════════╝`,
        });
        continue;
      }

      if (command === 'ping') { await sock.sendMessage(sender, { text: '🏓 *Pong!* A-DERIC is active.' }); continue; }
      if (command === 'owner') { await sock.sendMessage(sender, { text: `👑 *Owner:* wa.me/${OWNER_NUMBER}` }); continue; }
      if (command === 'uptime') { 
          const uptime = process.uptime();
          const hours = Math.floor(uptime / 3600);
          const minutes = Math.floor((uptime % 3600) / 60);
          await sock.sendMessage(sender, { text: `⏱️ *Uptime:* ${hours}h ${minutes}m` }); 
          continue; 
      }

      // --- GROUP MANAGEMENT ---
      if (isGroup) {
        let groupMetadata;
        try { groupMetadata = groupCache.get(sender) || await sock.groupMetadata(sender); } catch(e) { continue; }
        groupCache.set(sender, groupMetadata);
        const isAdmin = groupMetadata.participants.find(p => p.id === msg.key.participant)?.admin;
        const botIsAdmin = groupMetadata.participants.find(p => p.id === sock.user.id)?.admin;
        const mentioned = msg.message.extendedTextMessage?.contextInfo?.mentionedJid || [];
        const target = mentioned[0];

        if (['kick', 'add', 'promote', 'demote'].includes(command)) {
          if (!isAdmin && !isOwner) { await sock.sendMessage(sender, { text: '❌ *Access Denied.* You are not an admin.' }); continue; }
          if (!botIsAdmin) { await sock.sendMessage(sender, { text: '❌ *Access Denied.* I need admin privileges.' }); continue; }
          let action = command === 'kick' ? 'remove' : command;
          
          if (action === 'add') {
            const number = args[0]?.replace(/[^0-9]/g, '');
            if (!number) { await sock.sendMessage(sender, { text: '❌ *Error:* Provide a valid number.' }); continue; }
            await sock.groupParticipantsUpdate(sender, [`${number}@s.whatsapp.net`], 'add');
          } else if (target) {
            await sock.groupParticipantsUpdate(sender, [target], action);
          } else {
            await sock.sendMessage(sender, { text: '❌ *Error:* Tag a user first.' });
            continue;
          }
          await sock.sendMessage(sender, { text: `✅ *Success:* Action \`${command}\` executed.` });
          continue;
        }

        if (command === 'tagall' || command === 'hidetag') {
          if (!isAdmin && !isOwner) { await sock.sendMessage(sender, { text: '❌ *Access Denied.* Admin only.' }); continue; }
          const members = groupMetadata.participants.map(p => p.id);
          const tagText = args.join(' ') || 'Attention Everyone!';
          if (command === 'tagall') {
              await sock.sendMessage(sender, { text: `📢 *Announcement:* ${tagText}\n\n${members.map(m => `@${m.split('@')[0]}`).join(' ')}`, mentions: members });
          } else {
              await sock.sendMessage(sender, { text: tagText, mentions: members });
          }
          continue;
        }

        if (command === 'mute' || command === 'unmute') {
          if (!isAdmin && !isOwner) { await sock.sendMessage(sender, { text: '❌ *Access Denied.* Admin only.' }); continue; }
          if (!botIsAdmin) { await sock.sendMessage(sender, { text: '❌ *Access Denied.* I need admin rights.' }); continue; }
          await sock.groupSettingUpdate(sender, command === 'mute' ? 'announcement' : 'not_announcement');
          await sock.sendMessage(sender, { text: `✅ *Group ${command === 'mute' ? 'Muted' : 'Unmuted'}.*` });
          continue;
        }

        if (command === 'antilink') {
          if (!isAdmin && !isOwner) { await sock.sendMessage(sender, { text: '❌ *Access Denied.* Admin only.' }); continue; }
          const mode = args[0]?.toLowerCase();
          global.antilinkGroups = global.antilinkGroups || new Set();
          if (mode === 'on') global.antilinkGroups.add(sender); 
          else if (mode === 'off') global.antilinkGroups.delete(sender);
          else { await sock.sendMessage(sender, { text: '❌ Usage: .antilink on/off' }); continue; }
          await sock.sendMessage(sender, { text: `✅ *Antilink turned ${mode.toUpperCase()}.*` });
          continue;
        }
      }

      // --- MEDIA & TOOLS ---
      if (command === 'sticker') {
        const quoted = msg.message.extendedTextMessage?.contextInfo?.quotedMessage;
        if (!quoted || (!quoted.imageMessage && !quoted.videoMessage)) { await sock.sendMessage(sender, { text: '❌ *Reply to an image or video.*' }); continue; }
        await sock.sendMessage(sender, { text: '⏳ *Processing sticker...*' });
        try {
          const buffer = await downloadMediaMessage({ message: quoted, key: msg.key }, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage });
          const webp = await sharp(buffer).webp({ quality: 80 }).toBuffer();
          await sock.sendMessage(sender, { sticker: webp });
        } catch (e) { await sock.sendMessage(sender, { text: '❌ *Failed to create sticker.*' }); }
        continue;
      }

      if (command === 'toimg') {
        const quoted = msg.message.extendedTextMessage?.contextInfo?.quotedMessage;
        if (!quoted || !quoted.stickerMessage) { await sock.sendMessage(sender, { text: '❌ *Reply to a sticker.*' }); continue; }
        try {
          const buffer = await downloadMediaMessage({ message: quoted, key: msg.key }, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage });
          const png = await sharp(buffer).png().toBuffer();
          await sock.sendMessage(sender, { image: png, caption: '✅ *Sticker converted to Image.*' });
        } catch (e) { await sock.sendMessage(sender, { text: '❌ *Failed to convert.*' }); }
        continue;
      }

      if (command === 'blur') {
        const quoted = msg.message.extendedTextMessage?.contextInfo?.quotedMessage;
        if (!quoted || !quoted.imageMessage) { await sock.sendMessage(sender, { text: '❌ *Reply to an image.*' }); continue; }
        try {
          const buffer = await downloadMediaMessage({ message: quoted, key: msg.key }, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage });
          const blurred = await sharp(buffer).blur(15).toBuffer();
          await sock.sendMessage(sender, { image: blurred, caption: '✅ *Image blurred.*' });
        } catch (e) { await sock.sendMessage(sender, { text: '❌ *Failed to blur image.*' }); }
        continue;
      }

      if (command === 'play') {
        const query = args.join(' ');
        if (!query) { await sock.sendMessage(sender, { text: '❌ *Provide a song name or URL.*' }); continue; }
        await sock.sendMessage(sender, { text: '⏳ *Downloading audio, please wait...*' });
        try {
          let url = query;
          if (!ytdl.validateURL(query)) {
            const search = await axios.get(`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`);
            const videoId = search.data.match(/"videoId":"([^"]+)/)?.[1];
            if (!videoId) throw new Error('No results');
            url = `https://www.youtube.com/watch?v=${videoId}`;
          }
          const info = await ytdl.getInfo(url);
          const audioStream = ytdl(url, { filter: 'audioonly', quality: 'highestaudio' });
          const chunks = [];
          for await (const chunk of audioStream) chunks.push(chunk);
          await sock.sendMessage(sender, { audio: Buffer.concat(chunks), mimetype: 'audio/mp4', fileName: `${info.videoDetails.title}.mp3` });
        } catch (e) { await sock.sendMessage(sender, { text: '❌ *Download failed. Check URL.*' }); }
        continue;
      }

      // --- AI & UTILITY ---
      if (command === 'ai') {
        const prompt = args.join(' ');
        if (!prompt) { await sock.sendMessage(sender, { text: '❌ *Provide a prompt.*' }); continue; }
        await sock.sendMessage(sender, { text: '🧠 *Thinking...*' });
        try {
          const res = await axios.get(`https://text.pollinations.ai/${encodeURIComponent(prompt)}`);
          await sock.sendMessage(sender, { text: `🌑 *A-DERIC AI:*\n\n${res.data}` });
        } catch (e) { await sock.sendMessage(sender, { text: '❌ *AI service unavailable.*' }); }
        continue;
      }

      if (command === 'weather') {
        const city = args.join(' ');
        if (!city) { await sock.sendMessage(sender, { text: '❌ *Provide a city name.*' }); continue; }
        try {
          const res = await axios.get(`https://wttr.in/${encodeURIComponent(city)}?format=j1`);
          const current = res.data.current_condition[0];
          await sock.sendMessage(sender, { text: `🌤️ *Weather: ${city}*\n\n🌡️ Temp: ${current.temp_C}°C\n💧 Humidity: ${current.humidity}%\n☁️ Condition: ${current.weatherDesc[0].value}` });
        } catch (e) { await sock.sendMessage(sender, { text: '❌ *Failed to fetch weather.*' }); }
        continue;
      }

      if (command === 'joke') {
        try {
          const res = await axios.get('https://official-joke-api.appspot.com/random_joke');
          await sock.sendMessage(sender, { text: `😂 *Joke Time!*\n\n${res.data.setup}\n\n||${res.data.punchline}||` });
        } catch (e) { await sock.sendMessage(sender, { text: '❌ *Failed to fetch a joke.*' }); }
        continue;
      }
    }

    // --- ANTILINK EXECUTION ---
    if (global.antilinkGroups?.has(sender) && !msg.key.fromMe) {
      const body = msg.message.conversation || msg.message.extendedTextMessage?.text || '';
      const linkPattern = /(https?:\/\/[^\s]+)/g;
      if (linkPattern.test(body)) {
        try {
            const groupMetadata = groupCache.get(sender) || await sock.groupMetadata(sender);
            const botIsAdmin = groupMetadata.participants.find(p => p.id === sock.user.id)?.admin;
            if (botIsAdmin) {
              await sock.sendMessage(sender, { delete: msg.key });
              await sock.sendMessage(sender, { text: `🚫 *Antilink:* @${msg.key.participant.split('@')[0]}, links are forbidden here.`, mentions: [msg.key.participant] });
            }
        } catch(e) {}
      }
    }
  });
}

startBot();