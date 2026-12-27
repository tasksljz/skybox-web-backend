#pragma once
inline int opus_packet_get_nb_channels(const unsigned char*) { return 0; }  // 语音尚未移植，收到的语音包直接丢弃
inline int opus_packet_get_nb_samples(const unsigned char*, int, int) { return 0; }
