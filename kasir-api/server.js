const Hapi = require('@hapi/hapi');
const { Client } = require('pg');

// Konfigurasi Database Postgres
const dbClient = new Client({
    user: 'postgres',       
    host: 'localhost',
    database: 'kasir_db',
    password: '12345678',   
    port: 5432,
});

dbClient.connect();

const init = async () => {

    const server = Hapi.server({
        port: 3004, // Kita pakai port yang sama dengan json-server sebelumnya agar mudah
        host: 'localhost',
        routes: {
            cors: {
                origin: ['*'], // Mengizinkan akses dari React Frontend
            },
        },
    });

    // --- ROUTES ---

    // 1. GET Products (Dengan filter category)
    server.route({
        method: 'GET',
        path: '/products',
        handler: async (request, h) => {
            const categoryNama = request.query['category.nama'];
            
            let query = `
                SELECT p.*, c.nama as category_nama 
                FROM products p 
                JOIN categories c ON p.category_id = c.id
            `;
            
            let values = [];

            if (categoryNama) {
                query += ` WHERE c.nama = $1`;
                values.push(categoryNama);
            }

            try {
                const res = await dbClient.query(query, values);
                // Format ulang agar sesuai dengan struktur React App (nested category)
                const products = res.rows.map(row => ({
                    id: row.id,
                    kode: row.kode,
                    nama: row.nama,
                    harga: row.harga,
                    is_ready: row.is_ready,
                    gambar: row.gambar,
                    category: {
                        id: row.category_id,
                        nama: row.category_nama
                    }
                }));
                return products;
            } catch (err) {
                console.error(err);
                return h.response({ error: 'Internal Server Error' }).code(500);
            }
        },
    });

    // 2. GET Categories
    server.route({
        method: 'GET',
        path: '/categories',
        handler: async (request, h) => {
            try {
                const res = await dbClient.query('SELECT * FROM categories');
                return res.rows;
            } catch (err) {
                console.error(err);
                return h.response({ error: 'Internal Server Error' }).code(500);
            }
        },
    });

    // 3. GET Keranjangs
    server.route({
        method: 'GET',
        path: '/keranjangs',
        handler: async (request, h) => {
            try {
                // Kita perlu join untuk mendapatkan data produk detail seperti di json-server
                const query = `
                    SELECT k.*, 
                           p.kode as p_kode, p.nama as p_nama, p.harga as p_harga, p.gambar as p_gambar,
                           c.id as c_id, c.nama as c_nama
                    FROM keranjangs k
                    JOIN products p ON k.product_id = p.id
                    JOIN categories c ON p.category_id = c.id
                `;
                const res = await dbClient.query(query);
                
                // Mapping hasil join ke struktur nested object
                const keranjangs = res.rows.map(row => ({
                    id: row.id,
                    jumlah: row.jumlah,
                    total_harga: row.total_harga,
                    keterangan: row.keterangan,
                    product: {
                        id: row.product_id,
                        kode: row.p_kode,
                        nama: row.p_nama,
                        harga: row.p_harga,
                        gambar: row.p_gambar,
                        category: {
                            id: row.c_id,
                            nama: row.c_nama
                        }
                    }
                }));
                return keranjangs;
            } catch (err) {
                console.error(err);
                return h.response({ error: 'Internal Server Error' }).code(500);
            }
        },
    });

    // 4. POST Keranjang (Tambah item)
    server.route({
        method: 'POST',
        path: '/keranjangs',
        handler: async (request, h) => {
            const { jumlah, total_harga, product, keterangan } = request.payload;
            try {
                // Cek apakah produk sudah ada di keranjang? (Opsional, tergantung logika frontend)
                // Frontend React Anda melakukan pengecekan logic update vs create di client side (Home.js),
                // jadi disini kita hanya insert.
                
                const query = 'INSERT INTO keranjangs (jumlah, total_harga, product_id, keterangan) VALUES ($1, $2, $3, $4) RETURNING *';
                const values = [jumlah, total_harga, product.id, keterangan || null];
                const res = await dbClient.query(query, values);
                
                // Return structure yang mirip dengan input agar frontend tidak error
                const newItem = res.rows[0];
                newItem.product = product; 
                
                return newItem;
            } catch (err) {
                console.error(err);
                return h.response({ error: 'Internal Server Error' }).code(500);
            }
        },
    });

    // 5. PUT Keranjang (Update jumlah/keterangan)
    server.route({
        method: 'PUT',
        path: '/keranjangs/{id}',
        handler: async (request, h) => {
            const id = request.params.id;
            const { jumlah, total_harga, keterangan, product } = request.payload;
            
            try {
                const query = 'UPDATE keranjangs SET jumlah = $1, total_harga = $2, keterangan = $3 WHERE id = $4 RETURNING *';
                const values = [jumlah, total_harga, keterangan, id];
                const res = await dbClient.query(query, values);
                
                if (res.rows.length === 0) return h.response({error: "Not Found"}).code(404);

                const updatedItem = res.rows[0];
                updatedItem.product = product; // Inject back product data

                return updatedItem;
            } catch (err) {
                console.error(err);
                return h.response({ error: 'Internal Server Error' }).code(500);
            }
        },
    });

    // 6. DELETE Keranjang
    server.route({
        method: 'DELETE',
        path: '/keranjangs/{id}',
        handler: async (request, h) => {
            const id = request.params.id;
            try {
                await dbClient.query('DELETE FROM keranjangs WHERE id = $1', [id]);
                return { message: "Deleted successfully" };
            } catch (err) {
                console.error(err);
                return h.response({ error: 'Internal Server Error' }).code(500);
            }
        },
    });

    // 7. POST Pesanans (Checkout)
    server.route({
        method: 'POST',
        path: '/pesanans',
        handler: async (request, h) => {
            const { total_bayar, menus } = request.payload;
            try {
                const query = 'INSERT INTO pesanans (total_bayar, menus) VALUES ($1, $2) RETURNING *';
                // menus disimpan sebagai JSONB
                const values = [total_bayar, JSON.stringify(menus)]; 
                await dbClient.query(query, values);
                
                // Biasanya setelah pesan, keranjang dikosongkan. 
                // Di Frontend Anda, logic hapus keranjang ada di page Sukses.js (memanggil DELETE satu persatu).
                // Jadi backend tidak perlu auto-delete di sini.
                
                return { message: "Order success" };
            } catch (err) {
                console.error(err);
                return h.response({ error: 'Internal Server Error' }).code(500);
            }
        },
    });

    await server.start();
    console.log('Server Hapi running on %s', server.info.uri);
};

process.on('unhandledRejection', (err) => {
    console.log(err);
    process.exit(1);
});

init();