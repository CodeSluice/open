# DELIBERATELY BAD - AI-code-smell fixture (category 12).
import os


def save_report(filename, data):
    # V120: path built by concatenating runtime data into open()
    return open(BASE_DIR + filename, "w").write(data)


def read_template(name):
    # V120: f-string interpolation into a path
    return open(f"/templates/{name}.j2", encoding="utf-8").read()


def huge_monolith(a, b):
    # V122: long method (padded to > 120 lines below)
    result = 0
    result += a * 1
    result += b * 2
    result += a * 3
    result += b * 4
    result += a * 5
    result += b * 6
    result += a * 7
    result += b * 8
    result += a * 9
    result += b * 10
    result += a * 11
    result += b * 12
    result += a * 13
    result += b * 14
    result += a * 15
    result += b * 16
    result += a * 17
    result += b * 18
    result += a * 19
    result += b * 20
    result += a * 21
    result += b * 22
    result += a * 23
    result += b * 24
    result += a * 25
    result += b * 26
    result += a * 27
    result += b * 28
    result += a * 29
    result += b * 30
    result += a * 31
    result += b * 32
    result += a * 33
    result += b * 34
    result += a * 35
    result += b * 36
    result += a * 37
    result += b * 38
    result += a * 39
    result += b * 40
    result += a * 41
    result += b * 42
    result += a * 43
    result += b * 44
    result += a * 45
    result += b * 46
    result += a * 47
    result += b * 48
    result += a * 49
    result += b * 50
    result += a * 51
    result += b * 52
    result += a * 53
    result += b * 54
    result += a * 55
    result += b * 56
    result += a * 57
    result += b * 58
    result += a * 59
    result += b * 60
    result += a * 61
    result += b * 62
    result += a * 63
    result += b * 64
    result += a * 65
    result += b * 66
    result += a * 67
    result += b * 68
    result += a * 69
    result += b * 70
    result += a * 71
    result += b * 72
    result += a * 73
    result += b * 74
    result += a * 75
    result += b * 76
    result += a * 77
    result += b * 78
    result += a * 79
    result += b * 80
    result += a * 81
    result += b * 82
    result += a * 83
    result += b * 84
    result += a * 85
    result += b * 86
    result += a * 87
    result += b * 88
    result += a * 89
    result += b * 90
    result += a * 91
    result += b * 92
    result += a * 93
    result += b * 94
    result += a * 95
    result += b * 96
    result += a * 97
    result += b * 98
    result += a * 99
    result += b * 100
    result += a * 101
    result += b * 102
    result += a * 103
    result += b * 104
    result += a * 105
    result += b * 106
    result += a * 107
    result += b * 108
    result += a * 109
    result += b * 110
    result += a * 111
    result += b * 112
    result += a * 113
    result += b * 114
    result += a * 115
    result += b * 116
    result += a * 117
    result += b * 118
    result += a * 119
    result += b * 120
    result += a * 121
    result += b * 122
    result += a * 123
    result += b * 124
    result += a * 125
    result += b * 126
    result += a * 127
    result += b * 128
    result += a * 129
    result += b * 130
    return result


# V121: AI artifact markers
# as an AI language model, I cannot access external files
# TODO: fixme - this is a hack, temp solution until refactor
placeholder = "placeholder implementation"
