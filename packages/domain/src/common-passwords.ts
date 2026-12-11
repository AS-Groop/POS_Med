/**
 * Eng ko'p uchraydigan parollar (kichik harfda, kamida 6 belgi): xalqaro ro'yxatlardagi keng tarqalganlar va mahalliy so'zlar.
 * `validatePassword` ularni rad etadi (docs/XAVFSIZLIK.md, X5). Bo'sh joy bilan ajratilgan.
 */
export const COMMON_PASSWORDS: ReadonlySet<string> = new Set(`
123456 1234567 12345678 123456789 1234567890 12345678910 0123456789 0987654321 987654321 87654321 7654321 654321
012345 01234567 112233 11223344 1122334455 121212 12121212 123123 123123123 1231234 123321 123321123 12344321 1234554321
123454321 131313 141414 151515 159357 159753 147258 147258369 147852 147852369 142536 258456 258369 321321 321654 321654987
369258147 456456 456789 456123 741852 741852963 789456 789456123 789789 963852 963852741 852456 100200 101010 102030 10203040
111222 111222333 222333 232323 252525 686868 696969 777888 789123 898989 909090 112358 123789 123987 135790 1357924680 246810
2468101214 199019 200000 2000000 20002000 100000 1000000 102938 1029384756 998877 99887766 665544 554433 445566 334455
19901990 19911991 19921992 19931993 19941994 19951995 19961996 19971997 19981998 19991999 20012001 20102010 20202020
20212021 20222022 20232023 20242024 20252025 20262026 20272027
1q2w3e 1q2w3e4r 1q2w3e4r5t 1q2w3e4r5t6y 1qaz2wsx 1qaz2wsx3edc 1qazxsw2 1qaz1qaz 2wsx3edc q1w2e3 q1w2e3r4 q1w2e3r4t5 qaz123 qazwsx
qazwsx123 qazwsxedc qwerty qwerty1 qwerty12 qwerty123 qwerty1234 qwerty12345 qwerty123456 qwertyu qwertyui qwertyuiop qwert12345
qwe123 qweasd qweasd123 qweasdzxc qweqwe qweqwe123 qweewq qwer1234 qwert123 123qwe 123qweasd 1234qwer 12345qwert 123456qwerty
asdasd asdasd123 asdfasdf asdfgh asdfgh123 asdfghj asdfghjk asdfghjkl asd123 asd123456 asdf1234 zxcvbn zxcvbnm zxcvbnm123 zxc123
zxczxc zaq123 zaq12wsx zaq1zaq1 ytrewq poiuyt poiuytrewq lkjhgf mnbvcx mnbvcxz йцукен йцукенг фывапр ячсмить
password password1 password12 password123 password1234 password2024 password2025 password2026 password! password1! p@ssword p@ssw0rd
p@ssword1 p@ssw0rd1 p@ssw0rd123 passw0rd passw0rd1 pa$$word pa$$w0rd pass123 pass1234 pass12345 passpass passwd passwort
admin1 admin12 admin123 admin1234 admin12345 admin123456 admin2024 admin2025 admin2026 admin@123 adminadmin administrator
root123 rootroot toor123 test123 test1234 test12345 testtest tester test2026 demo123 demo1234 guest123 guest1234 user123 user1234
username login123 default default1 changeme changeme1 changeme123 letmein letmein1 letmein123 welcome welcome1 welcome123 master
master123 manager manager1 manager123 secret secret1 secret123 access access14 temp123 temp1234 temporary system system123 server123
support support123 operator operator1 operator123 service service1 office office123 company company1 pharmacy pharmacy1 pharmacy123
abc123 abc1234 abc12345 abc123456 abcabc abcd1234 abcd12345 abcdef abcdef123 abcdefg abcdefgh abcdefg1 a123456 a1234567 a12345678
a123456789 aa123456 aa12345678 a1b2c3 a1b2c3d4 a1b2c3d4e5 aaa111 aaa123 q12345 q123456 q1234567 q123456789 z123456 x123456 123abc
123456a 123456aa 123456q 1234567a 12345678a 123456789a 12345a 12345q 12345qwe 1234abcd
iloveyou iloveyou1 iloveyou2 ilovegod loveme lovely lover1 loveyou princess princess1 sunshine sunshine1 monkey monkey1 monkey123
dragon dragon1 dragon123 football football1 baseball baseball1 basketball superman superman1 batman batman1 spiderman pokemon pokemon1
shadow shadow1 michael michael1 jordan jordan23 jennifer jessica ashley daniel daniel1 andrew charlie charlie1 thomas robert
hunter hunter2 killer killer1 trustno1 starwars freedom freedom1 whatever computer computer1 internet internet1 samsung samsung1
google google1 google123 facebook facebook1 iphone android windows windows1 microsoft telegram telegram1 instagram youtube
hello1 hello123 hellohello cookie cheese pepper ginger flower flowers summer summer1 winter winter1 spring autumn summer2025 summer2026
winter2025 winter2026 summer123 monday friday january august1 december diamond silver golden purple orange yellow soccer hockey
mustang ferrari porsche mercedes toyota chevrolet lacetti matrix phoenix tigger maggie buster ranger corvette harley
naruto minecraft roblox fortnite chelsea liverpool arsenal barcelona realmadrid ronaldo ronaldo7 messi10 juventus
marina natasha svetlana nastya tatyana sergey andrey dmitriy aleksandr vladimir maksim ekaterina lyubov
parol1 parol12 parol123 parol1234 parol12345 parol123456 parol2024 parol2025 parol2026 parolparol parolim parol_123 maxfiy maxfiy1 maxfiy123
kassa1 kassa12 kassa123 kassa1234 kassa12345 kassa2025 kassa2026 kassir kassir1 kassir12 kassir123 kassir1234 kassir2026
dorixona dorixona1 dorixona12 dorixona123 dorixona1234 dorixona2025 dorixona2026 apteka apteka1 apteka12 apteka123 apteka1234 apteka2026
farmatsevt farmasevt farmacevt provizor mudir123 mudir1234 egasi123 omborchi ombor123 ombor1234 sklad123 buxgalter buxgalter1 buxgalter123
direktor direktor1 direktor123 rahbar rahbar123 xodim123 savdo123 sotuvchi sotuvchi1 posmed posmed1 posmed123 pos123 pos1234 tibbiyot
toshkent toshkent1 toshkent01 toshkent123 toshkent2026 tashkent tashkent1 tashkent123 uzbekistan uzbekistan1 uzbekistan123 ozbekiston
o'zbekiston ozbekiston1 ozbekiston123 samarqand samarqand1 samarkand buxoro buxoro1 andijon andijon1 namangan namangan1 fargona fargona1
xorazm xorazm1 qarshi1 termiz navoiy nukus1 jizzax guliston vatanim vatan1 pahtakor paxtakor paxtakor1 bunyodkor nasaf1
salom1 salom123 salomlar assalom assalomu assalomalaykum bismillah bismillah1 allohim allohuakbar alloh1 mashalloh inshaalloh ramazon
onajon onajonim otajon otajonim onamni bolajon bolajonim muhabbat sevgi1 sevgilim sevaman jonim1 jonginam yuragim baxtli baxtiyor hayotim
gulnora gulnoza dilnoza dilshod dilfuza malika malika1 nodira nilufar madina madina1 zarina shahzod shahzoda sherzod jasur1 jasurbek
aziz123 azizbek azizbek1 otabek otabek1 ulugbek ulugbek1 sardor sardor1 sardor123 jahongir javohir bobur1 bekzod bekzod1 farrux farhod
`.trim().split(/\s+/));
