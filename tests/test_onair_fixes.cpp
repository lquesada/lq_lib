// =============================================================================
// The LQ Digital Mode Family — Reference Implementation (lq_lib)
//
// Author:  Luis Quesada (HB9IPH)
// Web:     https://luisquesada.com
// Portal:  https://lquesada.github.io/lq_lib/
// GitHub:  https://github.com/lquesada/lq_lib
// App:     qFT8 — Portable Amateur Radio for Android (https://qft8.com)
//
// License: MIT License (https://github.com/lquesada/lq_lib/blob/main/LICENSE)
//
// Copyright (c) 2026 Luis Quesada (HB9IPH)
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in
// all copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
// =============================================================================

// On-air fixes (2026-12): three message shapes that went out wrong.
//  (a) Type 7 CALL non-std: a bracketed target callsign "<CALL>" must carry H20 = H24 >> 4 (paper, field
//      encodings), also when H24's top nibble is 0 (it used to carry H24 itself for 1 call in 16).
//  (b) A CALL with no locator carries the blank locator 32400 (it used to carry 0 = "AA00" in Type 6).
//  (c) "TARGET CALLER -08" (a report without R) is a CALL (no locator), never a REPORT+73 ("R-08").
// Receivers still read what earlier encoders sent: a Type 7 hash equal to H24 (top nibble 0) resolves to
// that call; a Type 6 locator 0 still decodes (as AA00, the value it carries).

#include <gtest/gtest.h>
#include "lq/message.h"
#include "lq/hash.h"
#include "lq/easy.h"
#include <cstring>
#include <string>
#include <string_view>
#include <vector>

using namespace lq;

namespace {

struct Packed {
    bool ok = false;
    Message parsed;
    Message decoded;
    uint8_t payload[PAYLOAD_BYTES] = {0};
};

Packed pack(const std::string& text) {
    Packed p;
    p.ok = parse_message(text, p.parsed) && encode_message(p.parsed, p.payload) && decode_message(p.payload, p.decoded);
    return p;
}

Packed pack_msg(const Message& m) {
    Packed p;
    p.parsed = m;
    p.ok = encode_message(m, p.payload) && decode_message(p.payload, p.decoded);
    return p;
}

// Type 7 = prefix 001, then the 20-bit target hash.
uint32_t type7_hash_field(const uint8_t payload[PAYLOAD_BYTES]) {
    BitBuffer bb(static_cast<const uint8_t*>(payload), PAYLOAD_BITS);
    EXPECT_EQ(bb.read_bits(3), 1u);
    return static_cast<uint32_t>(bb.read_bits(20));
}

// Type 6 = prefix 0100, 24 hash, 28 call, 1 suffix, then the 15-bit locator.
uint32_t type6_locator_field(const uint8_t payload[PAYLOAD_BYTES]) {
    BitBuffer bb(static_cast<const uint8_t*>(payload), PAYLOAD_BITS);
    EXPECT_EQ(bb.read_bits(4), 4u);
    bb.read_bits(24);
    bb.read_bits(28);
    bb.read_bits(1);
    return static_cast<uint32_t>(bb.read_bits(15));
}

// Type 5 = prefix 1, 28 call, 28 call, then the 15-bit locator.
uint32_t type5_locator_field(const uint8_t payload[PAYLOAD_BYTES]) {
    BitBuffer bb(static_cast<const uint8_t*>(payload), PAYLOAD_BITS);
    EXPECT_EQ(bb.read_bits(1), 1u);
    bb.read_bits(28);
    bb.read_bits(28);
    return static_cast<uint32_t>(bb.read_bits(15));
}

// Calls whose H24 has a zero top nibble (the case that went wrong), found by search so the test does not
// depend on one hand-picked call.
std::vector<std::string> low_nibble_calls(size_t want) {
    std::vector<std::string> out;
    const char* letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    for (int a = 0; a < 26 && out.size() < want; ++a)
        for (int b = 0; b < 26 && out.size() < want; ++b)
            for (int c = 0; c < 26 && out.size() < want; ++c) {
                std::string call = std::string("K1") + letters[a] + letters[b] + letters[c];
                if (hash_callsign_24(call) <= 0xFFFFFU) out.push_back(call);
            }
    return out;
}

} // namespace

// ---------------------------------------------------------------- (a)

TEST(OnAirFixes, KnownLowNibbleCallIsLow) {
    // The call quoted in the fault report: H24 = 0x0084D8, so H20 = 0x0084D.
    EXPECT_EQ(hash_callsign_24("K1AAX"), 0x0084D8u);
    EXPECT_EQ(hash_callsign_20("K1AAX"), 0x0084Du);
}

TEST(OnAirFixes, Type7BracketedTargetCarriesH20EveryShape) {
    auto calls = low_nibble_calls(40);
    ASSERT_GE(calls.size(), 20u);
    for (const auto& call : calls) {
        const std::string texts[] = {
            "<" + call + "> EA6/HB9IP/P -10",        // three tokens, bare report
            "CALL <" + call + "> EA6/HB9IP/P -10",   // explicit CALL
            "<" + call + "> EA6/HB9IP/P JN47",       // three tokens, locator
            "<" + call + "> EA6/HB9IP/P JN47 -10",   // four tokens
        };
        for (const auto& t : texts) {
            Packed p = pack(t);
            ASSERT_TRUE(p.ok) << t;
            ASSERT_EQ(p.decoded.type, MessageType::CALL_NONSTD) << t;
            EXPECT_EQ(type7_hash_field(p.payload), hash_callsign_20(call)) << t;
            EXPECT_EQ(p.decoded.hash_1, hash_callsign_20(call)) << t;
        }
    }
}

TEST(OnAirFixes, Type7HighNibbleCallUnchanged) {
    // A call with a non-zero top nibble was always right; it must stay bit-identical.
    const std::string call = "HB9IPH";
    ASSERT_GT(hash_callsign_24(call), 0xFFFFFU);
    Packed p = pack("<HB9IPH> 3B9/HB9IP/P +02");
    ASSERT_TRUE(p.ok);
    EXPECT_EQ(type7_hash_field(p.payload), hash_callsign_20(call));
}

TEST(OnAirFixes, Type7HexLiteralsUnchanged) {
    // A literal hash keeps its meaning: 5 hex digits = the 20-bit hash, 6 = a 24-bit hash (sent >> 4).
    Packed p5 = pack("<01a4f> EA6/HB9IP/P -03");
    ASSERT_TRUE(p5.ok);
    EXPECT_EQ(type7_hash_field(p5.payload), 0x01A4Fu);
    Packed p6 = pack("<1fe571> EA6/HB9IP/P -03");
    ASSERT_TRUE(p6.ok);
    EXPECT_EQ(type7_hash_field(p6.payload), 0x1FE57u);
}

TEST(OnAirFixes, Type7SixDigitHexLiteralJudgedByDigitCount) {
    // A literal 6-digit hex target is an H24 and goes out as H20 = H24 >> 4, also when its top nibble is 0 (the paper's own
    // example: H20 0x01A4F for H24 0x01A4F2). Before, it was judged by its value and a leading-0 H24 went out unshifted.
    const struct { const char* text; uint32_t h20; } cases[] = {
        {"<0a9439> PJ4/K1ABC -10", 0x0A943u},     // K1ABP's H24, top nibble 0
        {"<0A9439> PJ4/K1ABC -10", 0x0A943u},
        {"<0x0a9439> PJ4/K1ABC -10", 0x0A943u},
        {"<01a4f2> EA6/HB9IP/P -03", 0x01A4Fu},   // the paper's example
        {"<1fe571> EA6/HB9IP/P -03", 0x1FE57u},   // top nibble set: as before
        {"<0a943> PJ4/K1ABC -10", 0x0A943u},      // 5 digits = H20 as written: as before
        {"<a9439> PJ4/K1ABC -10", 0xA9439u},
    };
    for (const auto& c : cases) {
        Packed p = pack(c.text);
        ASSERT_TRUE(p.ok) << c.text;
        ASSERT_EQ(p.decoded.type, MessageType::CALL_NONSTD) << c.text;
        EXPECT_EQ(type7_hash_field(p.payload), c.h20) << c.text;
    }
    EXPECT_EQ(hash_callsign_20("K1ABP"), 0x0A943u);
}

TEST(OnAirFixes, Type7CalledStationResolvesItself) {
    const std::string call = "K1AAX";
    Packed p = pack("<K1AAX> EA6/HB9IP/P -10");
    ASSERT_TRUE(p.ok);
    std::string_view known[] = {call};
    Message m;
    ASSERT_TRUE(decode_message(p.payload, m, known, 1));
    EXPECT_EQ(m.call_1, call);
}

TEST(OnAirFixes, Type7LegacyFrameStillResolves) {
    // What an earlier encoder sent for <K1AAX>: H24 itself (0x084D8) in the 20-bit field.
    Message legacy;
    legacy.type = MessageType::CALL_NONSTD;
    legacy.hash_1 = hash_callsign_24("K1AAX");   // <= 0xFFFFF: written as is
    legacy.call_2 = "EA6/HB9IP/P";
    legacy.rst_db = -10;
    Packed p = pack_msg(legacy);
    ASSERT_TRUE(p.ok);
    ASSERT_EQ(type7_hash_field(p.payload), 0x084D8u);
    std::string_view known[] = {"W1AW", "K1AAX"};
    Message m;
    ASSERT_TRUE(decode_message(p.payload, m, known, 2));
    EXPECT_EQ(m.call_1, "K1AAX");
}

// ---------------------------------------------------------------- (b)

TEST(OnAirFixes, Type6WithoutLocatorSendsBlank) {
    Packed p = pack("CALL <K1ABC/P> HB9IPH -08");
    ASSERT_TRUE(p.ok);
    ASSERT_EQ(p.decoded.type, MessageType::CALL_STD_SUF);
    EXPECT_EQ(type6_locator_field(p.payload), 32400u);
    EXPECT_EQ(p.decoded.locator, "");
    EXPECT_EQ(format_message(p.decoded).find("AA00"), std::string::npos) << format_message(p.decoded);
}

TEST(OnAirFixes, Type6WithLocatorUnchanged) {
    Packed p = pack("<01a4f2> HB9IPH/P JN47 -03");
    ASSERT_TRUE(p.ok);
    ASSERT_EQ(p.decoded.type, MessageType::CALL_STD_SUF);
    EXPECT_EQ(p.decoded.locator, "JN47");
}

TEST(OnAirFixes, MakeCallWithoutLocatorSendsBlank) {
    Message m = make_call("K1ABC/P", "HB9IPH", "", -8);
    Packed p = pack_msg(m);
    ASSERT_TRUE(p.ok);
    ASSERT_EQ(p.decoded.type, MessageType::CALL_STD_SUF);
    EXPECT_EQ(type6_locator_field(p.payload), 32400u);
    EXPECT_EQ(p.decoded.locator, "");
}

TEST(OnAirFixes, GridlessCallBetweenPlainCallsIsType5Blank) {
    // Canonical precedence (paper): two standard calls without suffix go as Type 5, which spells both out.
    for (const std::string t : {"CALL YO1YO HB9IPH -08", "YO1YO HB9IPH -08"}) {
        Packed p = pack(t);
        ASSERT_TRUE(p.ok) << t;
        ASSERT_EQ(p.decoded.type, MessageType::CALL_STD_NOSUF) << t;
        EXPECT_EQ(type5_locator_field(p.payload), 32400u) << t;
        EXPECT_EQ(p.decoded.call_1, "YO1YO");
        EXPECT_EQ(p.decoded.call_2, "HB9IPH");
        EXPECT_EQ(p.decoded.locator, "");
        EXPECT_EQ(p.decoded.rst_db, -8);
        EXPECT_EQ(format_message(p.decoded), "YO1YO HB9IPH -08");
    }
    Packed e = pack_msg(make_call("YO1YO", "HB9IPH", "", -8));
    ASSERT_TRUE(e.ok);
    EXPECT_EQ(e.decoded.type, MessageType::CALL_STD_NOSUF);
    EXPECT_EQ(e.decoded.locator, "");
}

TEST(OnAirFixes, Type6LegacyZeroLocatorStillDecodes) {
    // What an earlier encoder sent for "CALL <K1ABC/P> HB9IPH -08": Type 6, locator 0. It still decodes
    // (as "AA00", the value it carries: 0 is a valid locator and every locator round-trips).
    Message legacy;
    legacy.type = MessageType::CALL_STD_SUF;
    legacy.call_1 = "K1ABC/P";
    legacy.hash_1 = hash_callsign_24("K1ABC/P");
    legacy.call_2 = "HB9IPH";
    legacy.locator = "AA00";   // = 0 on the air
    legacy.rst_db = -8;
    Packed p = pack_msg(legacy);
    ASSERT_TRUE(p.ok);
    ASSERT_EQ(type6_locator_field(p.payload), 0u);
    EXPECT_EQ(p.decoded.locator, "AA00");
    std::string_view known[] = {"K1ABC/P"};
    Message m;
    ASSERT_TRUE(decode_message(p.payload, m, known, 1));
    EXPECT_EQ(m.call_1, "K1ABC/P");
}

TEST(OnAirFixes, Type6PlainPairWithLocatorStillNotResolvedToPlainCall) {
    // The precedence rule stays for frames that carry a locator: a plain pair with a locator goes as Type 5.
    Message m6;
    m6.type = MessageType::CALL_STD_SUF;
    m6.call_1 = "YO1YO";
    m6.hash_1 = hash_callsign_24("YO1YO");
    m6.call_2 = "HB9IPH";
    m6.locator = "JN47";
    m6.rst_db = -8;
    Packed p = pack_msg(m6);
    ASSERT_TRUE(p.ok);
    std::string_view known[] = {"YO1YO"};
    Message m;
    ASSERT_TRUE(decode_message(p.payload, m, known, 1));
    EXPECT_NE(m.call_1, "YO1YO");
}

// ---------------------------------------------------------------- (c)

TEST(OnAirFixes, BareReportIsCallNotReport73) {
    Packed p = pack("YO1YO HB9IPH -08");
    ASSERT_TRUE(p.ok);
    EXPECT_TRUE(p.decoded.is_call());
    EXPECT_FALSE(p.decoded.is_report73());

    Packed s = pack("<K1ABC/P> HB9IPH -08");
    ASSERT_TRUE(s.ok);
    EXPECT_EQ(s.decoded.type, MessageType::CALL_STD_SUF);
    EXPECT_EQ(type6_locator_field(s.payload), 32400u);
    EXPECT_EQ(s.decoded.hash_1, hash_callsign_24("K1ABC/P"));
}

TEST(OnAirFixes, ReportWithRStaysReport73) {
    Packed p = pack("YO1YO HB9IPH R-08");
    ASSERT_TRUE(p.ok);
    EXPECT_EQ(p.decoded.type, MessageType::REPORT73_STD);
    EXPECT_EQ(format_message(p.decoded), "YO1YO HB9IPH R-08");
    Packed m = pack("<K1ABC/P> HB9IPH R-08");
    ASSERT_TRUE(m.ok);
    EXPECT_EQ(m.decoded.type, MessageType::MULTI_REPORT73);
}

TEST(OnAirFixes, GridlessCallFormatsAndReparsesToTheSameBits) {
    for (const std::string t : {"YO1YO HB9IPH -08", "<K1ABC/P> HB9IPH -08", "CALL <K1ABC/P> HB9IPH +02"}) {
        Packed a = pack(t);
        ASSERT_TRUE(a.ok) << t;
        Message resolved = a.decoded;
        std::string_view known[] = {"K1ABC/P", "YO1YO"};
        resolve_callsigns(resolved, known, 2);
        Packed b = pack(format_message(resolved));
        ASSERT_TRUE(b.ok) << format_message(resolved);
        EXPECT_EQ(0, std::memcmp(a.payload, b.payload, PAYLOAD_BYTES)) << t << " -> " << format_message(resolved);
    }
}
