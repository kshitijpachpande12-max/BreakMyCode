n = int(input())
a = list(map(int, input().split()))
answer = 0
for i in range(n):
    for j in range(i + 1, n):
        if a[i] > a[j] and a[i] > 0:
            answer += 1
print(answer)
